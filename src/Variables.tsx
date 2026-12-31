import { tr } from "./language";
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
      throw Error(
        tr(
          "请检查环境文件路径，不能重复或留空。",
          "Check paths for empty or duplicate entries.",
        ),
      );
    files[path] = f.text;
  }
  const pairs = v.pairs.filter(([k, x]) => k || x);
  if (
    pairs.some(
      ([k, x]) => !/^[_A-Za-z][_A-Za-z0-9]*$/.test(k) || /[\r\n]/.test(x),
    )
  )
    throw Error(
      tr(
        "请检查变量名和值。每行填写一个变量。",
        "Check variable names and values, one per row.",
      ),
    );
  if (new Set(pairs.map((p) => p[0])).size !== pairs.length)
    throw Error(tr("项目变量名不能重复。", "Duplicate variable name."));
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
        throw Error(
          tr(
            "文件过大，最多 32 个，合计 192 KiB。",
            "Maximum 32 files, 192 KiB total.",
          ),
        );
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
      if (!text) throw Error(tr("请先填写变量。", "Enter variables first."));
      if (
        !confirm(
          tr(
            "将下载含表单原值的明文 .env 文件，不包含关联文件。请确保没有真实密钥。",
            "Download plain text values excluding linked files. Avoid real credentials.",
          ),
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
        {tr(
          "仅本次导入使用。手填值优先于选中的\n        .env，不读取系统变量。留空值表示已设置为空，删除整行表示未设置。",
          "For this import only. Form entries override the selected file. Empty values count as set. Delete the row to unset.",
        )}
      </p>
      {value.pairs.map(([k, x], i) => (
        <div key={i} className="pair">
          <input
            aria-label={tr("变量名 ", "Variable ") + (i + 1)}
            placeholder="PORT"
            value={k}
            onChange={(e) =>
              edit(
                value.pairs.map((p, j) => (i === j ? [e.target.value, x] : p)),
              )
            }
          />
          <input
            aria-label={tr("变量值 ", "Value ") + (i + 1)}
            type={
              /pass|key|secret|token|auth|credential|private|database_url|dsn/i.test(
                k,
              )
                ? "password"
                : "text"
            }
            autoComplete="off"
            placeholder={tr("变量值", "Value ")}
            value={x}
            onChange={(e) =>
              edit(
                value.pairs.map((p, j) => (i === j ? [k, e.target.value] : p)),
              )
            }
          />
          <button
            aria-label={tr("删除变量", "Remove variable")}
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
          {tr("＋ 添加变量", "＋ Add variable")}
        </button>
        <button onClick={() => picker.current?.click()}>
          <FilePlus2 size={15} />
          {tr("关联环境文件", "Link file")}
        </button>
        <button onClick={download}>
          <Download size={15} />
          {tr("生成 .env", "Generate .env")}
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
            aria-label={tr("相对路径", "Relative path")}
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
            aria-label={tr("解除关联", "Unlink")}
            onClick={() => update(value.linked.filter((_, j) => i !== j))}
          >
            <X size={16} />
          </button>
        </div>
      ))}
      <p>
        {tr(
          "仅选择可信文件。服务 env_file 可在关联后填写相对路径，如\n        config/web.env。普通值随快照明文保存。",
          "Use trusted files only. Assign relative paths to service files. Ordinary values are stored in plain text.",
        )}
      </p>
      {warning && <div role="alert">{warning}</div>}
      {retry && (
        <button className="primary" onClick={retry}>
          {tr("重新分析", "Analyze again")}
        </button>
      )}
    </fieldset>
  );
}
