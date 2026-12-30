import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import { formatCount, formatDuration, formatRate } from "../core/format.ts";
import type { Snapshot } from "../core/view.ts";

const MIN_WIDTH = 28;
const MAX_WIDTH = 56;

function throughput(tps: number, estimated: boolean): string {
  return `${estimated ? "~" : ""}${formatRate(tps)} t/s`;
}

/**
 * Plain-text geometry: the box is `outer` columns wide, with one column of
 * border and one column of padding on each side. Values are colored after the
 * padding is computed so ANSI escapes never affect alignment.
 */
export function renderReport(snapshot: Snapshot, theme: Theme, width: number): string[] {
  const outer = Math.max(MIN_WIDTH, Math.min(width, MAX_WIDTH));
  const inner = outer - 4;
  const border = theme.fg("border", "│");

  const row = (label: string, value: string, tone: ThemeColor | "default" = "default"): string => {
    const room = Math.max(inner - value.length - 1, 1);
    const text = label.length > room ? label.slice(0, room) : label;
    const padding = " ".repeat(Math.max(inner - text.length - value.length, 1));
    const painted = tone === "default" ? value : theme.fg(tone, value);
    return `${border} ${theme.fg("muted", text)}${padding}${painted} ${border}`;
  };

  const section = (title: string): string =>
    `${border} ${theme.fg("accent", title)}${" ".repeat(Math.max(inner - title.length, 0))} ${border}`;

  const blank = `${border}${" ".repeat(outer - 2)}${border}`;
  const top = theme.fg("border", `╭─ Token Speed ${"─".repeat(Math.max(outer - 16, 1))}╮`);
  const bottom = theme.fg("border", `╰${"─".repeat(outer - 2)}╯`);

  const lines: string[] = [top, blank, section("Last response")];
  if (snapshot.last === undefined) {
    lines.push(row("No completed response yet", ""));
  } else {
    const generation = snapshot.last.spanKind === "generation" ? throughput(snapshot.last.tps, snapshot.last.estimated) : "-";
    lines.push(
      row("Generation speed", generation),
      row("Request throughput", throughput(snapshot.last.requestTps, snapshot.last.estimated)),
      row("First token", formatDuration(snapshot.last.ttftMs)),
      row("Output", `${formatCount(snapshot.last.outputTokens)} tokens`),
      row("Duration", formatDuration(snapshot.last.durationMs)),
    );
  }

  lines.push(blank, section("Session"));
  if (snapshot.session === undefined) {
    lines.push(row("No completed responses yet", ""));
  } else {
    const generation =
      snapshot.session.generationTps === undefined
        ? "-"
        : throughput(snapshot.session.generationTps, snapshot.session.estimated);
    lines.push(
      row("Avg generation speed", generation),
      row("Avg request throughput", throughput(snapshot.session.requestTps, snapshot.session.estimated)),
      row("Average TTFT", formatDuration(snapshot.session.ttftMs)),
      row("Output", `${formatCount(snapshot.session.outputTokens)} tokens`),
      row("Responses", formatCount(snapshot.session.responses)),
    );
  }

  if (
    snapshot.phase === "waiting" ||
    snapshot.phase === "measuring" ||
    snapshot.phase === "streaming" ||
    snapshot.phase === "stalled"
  ) {
    lines.push(blank, section("Current request"));
    if (snapshot.phase === "waiting") {
      lines.push(row("Waiting for output", formatDuration(snapshot.waitingMs)));
    } else if (snapshot.phase === "measuring") {
      lines.push(row("Measuring", formatDuration(snapshot.waitingMs)));
    } else {
      lines.push(
        row("Elapsed", formatDuration(snapshot.live?.elapsedMs)),
        row("Live throughput", throughput(snapshot.live?.tps ?? 0, true)),
      );
      if (snapshot.phase === "stalled") {
        lines.push(row("Idle", formatDuration(snapshot.live?.idleMs), "warning"));
      }
    }
  }

  lines.push(blank, `${border} ${theme.fg("dim", "esc close")}${" ".repeat(Math.max(inner - 9, 0))} ${border}`, bottom);
  return lines;
}
