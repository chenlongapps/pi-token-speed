import type { Theme } from "@earendil-works/pi-coding-agent";
import { formatDuration, formatRate } from "../core/format.ts";
import type { Snapshot } from "../core/view.ts";

/**
 * The footer never competes with the conversation: values use `muted`, labels
 * use `dim`, nothing is bold. Only the state glyph keeps an accent color so
 * "is it running" stays readable at a glance.
 */
type Tone = "accent" | "success" | "warning" | "muted" | "dim";

interface Segment {
  tone: Tone;
  text: string;
}

function rateSegments(tps: number, estimated: boolean): Segment[] {
  return [{ tone: "muted", text: `${estimated ? "~" : ""}${formatRate(tps)} t/s` }];
}

function metricSegments(label: string, value: string): Segment[] {
  return [
    { tone: "dim", text: label },
    { tone: "muted", text: value },
  ];
}

/** Coarse elapsed text: the footer should not repaint ten times per second. */
function progress(ms: number | undefined): string {
  const elapsed = Math.max(ms ?? 0, 0);
  return formatDuration(Math.floor(elapsed / 500) * 500);
}

/**
 * Phase-specific content. The rate always leads, so its position does not move
 * between streaming, stalled and finished.
 */
function leadGroups(snapshot: Snapshot): Segment[][] {
  switch (snapshot.phase) {
    case "waiting":
    case "measuring":
      return [
        [
          { tone: "accent", text: "◌" },
          { tone: "dim", text: snapshot.phase },
          { tone: "muted", text: progress(snapshot.waitingMs) },
        ],
      ];
    case "streaming":
      return [[{ tone: "accent", text: "●" }, ...rateSegments(snapshot.live?.tps ?? 0, true)]];
    case "stalled":
      return [
        [{ tone: "warning", text: "◌" }, ...rateSegments(snapshot.live?.tps ?? 0, true)],
        [{ tone: "muted", text: progress(snapshot.live?.idleMs) }, { tone: "dim", text: "idle" }],
      ];
    case "done":
      return snapshot.last === undefined
        ? []
        : [
            [
              { tone: "success", text: "✓" },
              ...rateSegments(
                snapshot.last.tps,
                snapshot.last.estimated || snapshot.last.spanKind === "request",
              ),
            ],
          ];
    case "idle":
      return [];
  }
}

/**
 * Every state fits on one line: waiting for output, observed streaming speed,
 * or the latest completed response. Only the leading group changes between
 * states; session averages keep their slots so the line does not reshuffle.
 */
export function statusGroups(snapshot: Snapshot): Segment[][] {
  const groups = leadGroups(snapshot);
  const session = snapshot.session;
  if (session !== undefined) {
    const average = session.generationTps ?? session.requestTps;
    const estimated = session.estimated ? "~" : "";
    groups.push(metricSegments("AVG", `${estimated}${formatRate(average)} t/s`));
    if (session.ttftMs !== undefined) {
      groups.push(metricSegments("TTFT", formatDuration(session.ttftMs)));
    }
  }
  return groups;
}

export function renderStatus(theme: Theme, snapshot: Snapshot): string | undefined {
  const groups = statusGroups(snapshot);
  if (groups.length === 0) return undefined;
  const paint = (segment: Segment): string => theme.fg(segment.tone, segment.text);
  const separator = theme.fg("dim", " · ");
  return groups.map((group) => group.map(paint).join(" ")).join(separator);
}
