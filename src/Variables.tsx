import { useRef, useState } from "react";
import { FilePlus2, X, Download } from "lucide-react";

type Linked = { name: string; path: string; text: string };
export type Variables = { pairs: [string, string][]; linked: Linked[] };
export const emptyVariables = (): Variables => ({
  pairs: [["", ""]],
  linked: [],
});
export function options(v: Variables, acknowledged: boolean) {
  const files: Record<string, string> = Object.create(null);
  for (const f of v.linked) {
    const path = f.path.replace(/^\.\//, "");
    if (!path || path in files)
      throw Error("请检查环境文件路径，不能重复或留空。");
    files[path] = f.text;
  }
  const pairs = v.pairs.filter(([k, x]) => k || x);
  if (
    pairs.some(
      ([k, x]) => !/^[_A-Za-z][_A-Za-z0-9]*$/.test(k) || /[\r\n]/.test(x),
    )
  )
    throw Error("请检查变量名和值。每行填写一个变量。");
  if (new Set(pairs.map((p) => p[0])).size !== pairs.length)
    throw Error("项目变量名不能重复。");
  return {
    vars: pairs.map((p) => p.join("=")).join("\n"),
    files,
    acknowledged,
  };
}
export function VariablesPanel({
  value,
  onChange,
  retry,
  disabled,
}: {
  value: Variables;
  onChange: (v: Variables) => void;
  retry?: () => void;
  disabled: boolean;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [warning, warn] = useState("");
  const edit = (pairs: Variables["pairs"]) => onChange({ ...value, pairs });
  const update = (linked: Linked[]) => onChange({ ...value, linked });
  async function link(files: File[]) {
    try {
      if (
        files.some((f) => f.size > 192 * 1024) ||
        files.length + value.linked.length > 32 ||
        files.reduce((n, x) => n + x.size, 0) > 192 * 1024
      )
        throw Error("文件过大，最多 32 个，合计 192 KiB。");
      update([
        ...value.linked,
        ...(await Promise.all(
          files.map(async (f) => ({
            name: f.name,
            path: f.name,
            text: new TextDecoder("utf-8", { fatal: true }).decode(
              await f.arrayBuffer(),
            ),
          })),
        )),
      ]);
      warn("");
    } catch (e) {
      warn(String(e));
    }
  }
  function download() {
    try {
      const text = options(value, true).vars;
      if (!text) throw Error("请先填写变量。");
      if (
        !confirm(
          "将下载含表单原值的明文 .env 文件，不包含关联文件。请确保没有真实密钥。",
        )
      )
        return;
      const a = document.createElement("a");
      a.download = ".env";
      a.href = URL.createObjectURL(
        new Blob([text + "\n"], { type: "text/plain" }),
      );
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) {
      warn(String(e));
    }
  }
  return (
    <fieldset disabled={disabled} className="variables">
      <p>
        仅本次导入使用。手填值优先于选中的
        .env，不读取系统变量。留空值表示已设置为空，删除整行表示未设置。
      </p>
      {value.pairs.map(([k, x], i) => (
        <div key={i} className="pair">
          <input
            aria-label={"变量名 " + (i + 1)}
            placeholder="PORT"
            value={k}
            onChange={(e) =>
              edit(
                value.pairs.map((p, j) => (i === j ? [e.target.value, x] : p)),
              )
            }
          />
          <input
            aria-label={"变量值 " + (i + 1)}
            type={
              /pass|key|secret|token|auth|credential|private|database_url|dsn/i.test(
                k,
              )
                ? "password"
                : "text"
            }
            autoComplete="off"
            placeholder="变量值"
            value={x}
            onChange={(e) =>
              edit(
                value.pairs.map((p, j) => (i === j ? [k, e.target.value] : p)),
              )
            }
          />
          <button
            aria-label="删除变量"
            onClick={() => edit(value.pairs.filter((_, j) => i !== j))}
          >
            <X size={16} />
          </button>
        </div>
      ))}
      <div className="varTools">
        <button
          className="link"
          onClick={() => edit([...value.pairs, ["", ""]])}
        >
          ＋ 添加变量
        </button>
        <button onClick={() => picker.current?.click()}>
          <FilePlus2 size={15} />
          关联环境文件
        </button>
        <button onClick={download}>
          <Download size={15} />
          生成 .env
        </button>
      </div>
      <input
        hidden
        type="file"
        multiple
        ref={picker}
        onChange={(e) => {
          link(Array.from(e.target.files || []));
          e.target.value = "";
        }}
      />
      {value.linked.map((f, i) => (
        <div key={i} className="pair">
          <span>{f.name}</span>
          <input
            aria-label="相对路径"
            value={f.path}
            onChange={(e) =>
              update(
                value.linked.map((a, j) =>
                  i === j ? { ...f, path: e.target.value } : a,
                ),
              )
            }
          />
          <button
            aria-label="解除关联"
            onClick={() => update(value.linked.filter((_, j) => i !== j))}
          >
            <X size={16} />
          </button>
        </div>
      ))}
      <p>
        仅选择可信文件。服务 env_file 可在关联后填写相对路径，如
        config/web.env。普通值随快照明文保存。
      </p>
      {warning && <div role="alert">{warning}</div>}
      {retry && (
        <button className="primary" onClick={retry}>
          重新分析
        </button>
      )}
    </fieldset>
  );
}
