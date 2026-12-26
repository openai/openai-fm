import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { StreamLanguage } from "@codemirror/language";
import { csharp, java } from "@codemirror/legacy-modes/mode/clike";
import { go } from "@codemirror/legacy-modes/mode/go";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { ChevronDownIcon } from "@radix-ui/react-icons";
import { createTheme } from "@uiw/codemirror-themes";
import CodeMirror from "@uiw/react-codemirror";
import clsx from "clsx";
import { languages, type Language } from "@/lib/codeSnippet";
import { appStore } from "@/lib/store";
import { CodeCopyButton } from "../CodeCopyButton";
import { Block } from "./Block";
import s from "./DevMode.module.css";

const fmTheme = createTheme({
  theme: "light",
  settings: {
    background: "transparent",
    backgroundImage: "",
    foreground: "#222",
    caret: "#5d00ff",
    selection: "#FF4A0033",
    selectionMatch: "#FF4A0033",
    lineHighlight: "#8a91991a",
    gutterBackground: "transparent",
    gutterForeground: "transparent",
  },
  styles: [
    { tag: t.comment, color: "#666666" },
    { tag: t.variableName, color: "#171717" },
    { tag: [t.string, t.special(t.brace)], color: "#98521b" },
    { tag: t.number, color: "#98521b" },
    { tag: t.bool, color: "#98521b" },
    { tag: t.null, color: "#98521b" },
    { tag: t.keyword, color: "#bb3700" },
    { tag: t.operator, color: "#666666" },
    { tag: t.className, color: "#bb3700" },
    { tag: t.definition(t.typeName), color: "#666666" },
    { tag: t.typeName, color: "#666666" },
    { tag: [t.angleBracket, t.tagName, t.attributeName], color: "#00684e" },
  ],
});

const syntax = {
  py: python(),
  ts: javascript({ typescript: true }),
  cs: StreamLanguage.define(csharp),
  java: StreamLanguage.define(java),
  go: StreamLanguage.define(go),
  rb: StreamLanguage.define(ruby),
  curl: StreamLanguage.define(shell),
};

const editorTheme = EditorView.theme({
  ".cm-content": { padding: "12px 0" },
  ".cm-line": { padding: "0 12px" },
});

const editorAttributes = EditorView.contentAttributes.of({
  tabindex: "0",
  "aria-label": "Code snippet",
  "aria-readonly": "true",
});

export function DevMode({ code }: { code: string }) {
  const language = appStore.useState((state) => state.codeView);
  const picker = (
    <div className="relative max-w-full">
      <select
        aria-label="Code language"
        value={language}
        onChange={(event) => appStore.setState({ codeView: event.target.value as Language })}
        className="max-w-full cursor-pointer appearance-none rounded-md bg-black/5 py-2 pl-3 pr-8 hover:bg-black/10"
      >
        {Object.entries(languages).map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
      <ChevronDownIcon
        aria-hidden
        className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2"
      />
    </div>
  );

  return (
    <main className="@container flex-1 flex flex-col gap-3 w-full max-w-(--page-max-width) mx-auto">
      <Block
        title="Code snippet"
        action={
          <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
            {picker}
            <CodeCopyButton key={code} code={code} inline />
          </div>
        }
      >
        <div className={clsx(s.Container, "bg-screen")}>
          <CodeMirror
            key={language}
            value={code}
            editable={false}
            readOnly
            indentWithTab={false}
            height="var(--editor-height)"
            extensions={[syntax[language], EditorView.lineWrapping, editorTheme, editorAttributes]}
            basicSetup={{ lineNumbers: false, foldGutter: false, highlightActiveLine: false }}
            theme={fmTheme}
          />
        </div>
      </Block>
    </main>
  );
}
