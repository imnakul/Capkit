import { useEffect, useState } from "react";
import type { AiStatus } from "../../domain/ai";
import { listenForAiStatus, readAiStatus, setAiEnabled } from "../../lib/aiTauri";
import { describeInvokeError } from "../../lib/tauri";
import { Copy, Tick } from "../icons";
import { Button } from "../ui/Button";
import { IconSwap } from "../ui/IconSwap";
import { SettingRow } from "../ui/SettingRow";
import { Switch } from "../ui/Switch";

type StatusReading = {
  readonly status: AiStatus | null;
  readonly failure: string | null;
  readonly setStatus: (status: AiStatus) => void;
};

function useAiStatus(): StatusReading {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    const lifetime = { active: true, heard: false };
    const unlisten = listenForAiStatus((next) => {
      lifetime.heard = true;
      if (lifetime.active) setStatus(next);
    });
    unlisten.then(readAiStatus).then(
      (next) => { if (lifetime.active && !lifetime.heard) setStatus(next); },
      (error: unknown) => { if (lifetime.active) setFailure(describeInvokeError(error, "AI control could not be read")); },
    );
    return (): void => {
      lifetime.active = false;
      unlisten.then((stop) => stop()).catch(() => undefined);
    };
  }, []);
  return { status, failure, setStatus };
}

const nameList = new Intl.ListFormat("en", { type: "conjunction" });

function describeClients(clients: readonly string[]): string {
  const names = [...new Set(clients)];
  return `${nameList.format(names)} ${names.length === 1 ? "is" : "are"} connected.`;
}

function describeState(status: AiStatus): string {
  if (!status.enabled) return "Off. Nothing is listening.";
  if (status.state === "error") return status.error ?? "AI control could not start. Turn it off and on again.";
  if (status.state === "off") return "Starting…";
  return status.clients.length > 0 ? describeClients(status.clients) : "Ready. No AI app is connected.";
}

/** The one-line state shown while the AI control card is closed. */
export function AiControlSummary(): React.JSX.Element {
  const { status, failure } = useAiStatus();
  if (failure !== null) return <>Unavailable</>;
  if (status === null) return <span className="h-3 w-24 animate-pulse rounded-inner bg-content/10 motion-reduce:animate-none" />;
  const connected = status.clients.length > 0;
  return (
    <>
      <span className={`size-1.5 rounded-full ${dotColor(status)}`} />
      {!status.enabled ? "Off" : status.state === "error" ? "Could not start" : connected ? describeClients(status.clients).slice(0, -1) : "Ready"}
    </>
  );
}

function dotColor(status: AiStatus): string {
  if (status.state === "error") return "bg-danger";
  return status.clients.length > 0 ? "bg-success" : "bg-content/45";
}

type SetupTextProps = { title: string; hint: string; text: string; copyLabel: string };

function SetupText({ title, hint, text, copyLabel }: SetupTextProps): React.JSX.Element {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return (): void => window.clearTimeout(timer);
  }, [copied]);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setFailed(false);
      setCopied(true);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="surface-panel rounded-panel p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-body font-medium text-content">{title}</p>
          <p className="mt-0.5 text-pretty text-label text-content/60">{hint}</p>
        </div>
        <Button aria-label={copyLabel} onClick={() => void copy()}>
          <IconSwap active={copied} done={<Tick size={13} />} idle={<Copy size={13} />} />
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <pre className="mt-2 select-text whitespace-pre-wrap break-all rounded-control bg-content/4 px-2.5 py-2 font-mono text-label text-content/80">{text}</pre>
      {failed ? <p className="mt-2 text-label text-danger" role="alert">Could not copy. Select the text and copy it by hand.</p> : null}
    </div>
  );
}

/** The switch for AI apps on this computer, who is connected, and how to connect one. */
export function AiControlSettings(): React.JSX.Element {
  const { status, failure, setStatus } = useAiStatus();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function toggle(enabled: boolean): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      setStatus(await setAiEnabled(enabled));
    } catch (error: unknown) {
      setMessage(describeInvokeError(error, "AI control did not change"));
    } finally {
      setBusy(false);
    }
  }

  const problem = message ?? failure;
  const ready = status?.enabled === true && status.state === "listening";

  return (
    <div>
      <SettingRow label="Let AI apps use CapKit" hint="Apps such as Claude Code can edit in Studio and Motion, export, and ask to capture your screen. Only apps on this computer, and only while CapKit is open.">
        <Switch checked={status?.enabled ?? false} disabled={busy || status === null} label="Let AI apps use CapKit" onChange={(enabled) => void toggle(enabled)} />
      </SettingRow>
      <p aria-live="polite" className="mt-3 flex items-center gap-2 text-label text-content/60">
        {status === null ? null : <span className={`size-1.5 shrink-0 rounded-full ${dotColor(status)}`} />}
        {status === null ? failure === null ? "Checking…" : null : describeState(status)}
      </p>
      {problem === null ? null : <p className="mt-2 text-label text-danger" role="alert">{problem}</p>}
      {ready ? (
        <div className="mt-3 grid gap-3">
          <SetupText
            copyLabel="Copy the Claude Code command"
            hint="Run this once in a terminal."
            text={`claude mcp add capkit -- "${status.command}" --mcp`}
            title="Claude Code"
          />
          <SetupText
            copyLabel="Copy the setup for other apps"
            hint="Add this to the app's MCP settings file, then restart the app."
            text={JSON.stringify({ mcpServers: { capkit: { command: status.command, args: ["--mcp"] } } }, null, 2)}
            title="Claude Desktop, Cursor and others"
          />
          {status.command.toLowerCase().includes("\\windowsapps\\") ? (
            <p className="text-pretty text-label text-warning">This is the Microsoft Store version. Windows may stop other apps from starting it; if so, use the version from the CapKit website.</p>
          ) : null}
          <ul className="grid list-disc gap-1 pl-4 text-pretty text-label text-content/60">
            <li>CapKit asks you before every screenshot and recording.</li>
            <li>An AI app can open any picture or video on this computer. It never changes the original.</li>
            <li>Pictures it opens or captures are shown to that app, which may send them to its AI service.</li>
            <li>Exports go to “AI exports” in your screenshots folder. Nothing is replaced or deleted.</li>
          </ul>
        </div>
      ) : null}
    </div>
  );
}
