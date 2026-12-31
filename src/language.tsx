const english = localStorage.getItem("gitrun.language") === "en";
document.documentElement.lang = english ? "en" : "zh-CN";
export const tr = (zh: string, en: string) => (english ? en : zh);
export function Language() {
  return (
    <button
      className="language"
      onClick={() => {
        if (
          !window.confirm(
            tr(
              "切换语言将刷新页面，未保存的编辑会丢失。继续吗？",
              "Switch language and reload? Unsaved changes will be lost.",
            ),
          )
        )
          return;
        localStorage.setItem("gitrun.language", english ? "zh" : "en");
        location.reload();
      }}
    >
      {english ? "中文" : "EN"}
    </button>
  );
}
