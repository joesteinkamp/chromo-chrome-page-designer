import { useState, type ReactNode } from "react";
import type { Change } from "../../shared/types";
import { collapseBatches } from "../../shared/export";
import type { ArchivedSend } from "../App";
import { PaletteIcon, TextIcon, MoveIcon, ResizeIcon, ImageIcon, DeleteIcon, HideIcon, WrapIcon, DuplicateIcon, CommentIcon, DiamondIcon } from "../icons";
import { Badge, Button, EmptyState } from "../../ds";
import "./changes.css";

interface Props {
  changes: Change[];
  archivedSends: ArchivedSend[];
  onUndo: (changeId: string) => void;
  onUndoAll: () => void;
}

const TYPE_ICONS: Record<Change["type"], ReactNode> = {
  style: <PaletteIcon size={14} />,
  text: <TextIcon size={14} />,
  move: <MoveIcon size={14} />,
  resize: <ResizeIcon size={14} />,
  image: <ImageIcon size={14} />,
  delete: <DeleteIcon size={14} />,
  hide: <HideIcon size={14} />,
  wrap: <WrapIcon size={14} />,
  duplicate: <DuplicateIcon size={14} />,
  comment: <CommentIcon size={14} />,
  prop: <DiamondIcon size={14} />,
  token: <PaletteIcon size={14} />,
};

function relativeTime(timestamp: number): string {
  const diff = Math.floor((Date.now() - timestamp) / 1000);
  if (diff < 5) return "just now";
  if (diff < 60) return `${diff}s ago`;
  const mins = Math.floor(diff / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

/** Group changes by selector for display */
interface ChangeGroup {
  selector: string;
  changes: Change[];
}

function groupChanges(changes: Change[]): ChangeGroup[] {
  const collapsed = collapseBatches(changes);
  const map = new Map<string, Change[]>();
  for (const c of collapsed) {
    const existing = map.get(c.selector) || [];
    existing.push(c);
    map.set(c.selector, existing);
  }
  return Array.from(map.entries()).map(([selector, changes]) => ({
    selector,
    changes: changes.sort((a, b) => b.timestamp - a.timestamp),
  }));
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function ChangeRow({ change, detail, onUndo }: { change: Change; detail: string; onUndo?: () => void }) {
  return (
    <li className={`pd-changes__item ${onUndo ? "" : "pd-changes__item--sent"}`}>
      <span className="pd-changes__icon">{TYPE_ICONS[change.type]}</span>
      <span className="pd-changes__what">
        <span className="pd-changes__desc">{change.description}</span>
        <span className="pd-changes__detail">{detail}</span>
      </span>
      {onUndo && <Button size="sm" variant="ghost" label="Undo" onClick={onUndo} />}
    </li>
  );
}

export function ChangesTab({ changes, archivedSends, onUndo, onUndoAll }: Props) {
  const [showArchive, setShowArchive] = useState(false);
  const groups = groupChanges(changes);
  const sent = archivedSends.reduce((sum, s) => sum + s.changes.length, 0);

  return (
    <div className="pd-changes">
      <div className="pd-changes__toolbar">
        <Badge label={count(changes.length, "change")} />
        {changes.length > 0 && !showArchive && <Button size="sm" variant="destructive" label="Undo All" onClick={onUndoAll} />}
      </div>
      {archivedSends.length > 0 && (
        <Button size="sm" variant="ghost"
          label={showArchive ? "Hide previously sent changes" : `View previously sent changes (${count(archivedSends.length, "send")}, ${count(sent, "change")})`}
          onClick={() => setShowArchive((v) => !v)} />
      )}

      {showArchive
        ? archivedSends.map((send, i) => (
            <section key={send.id} className="pd-changes__group">
              <h3 className="pd-changes__group-title">
                <span>Send #{archivedSends.length - i}</span>
                <span className="pd-changes__detail">{relativeTime(send.timestamp)} · {count(send.changes.length, "change")}</span>
              </h3>
              <ul>{send.changes.map((c) => <ChangeRow key={c.id} change={c} detail={c.selector} />)}</ul>
            </section>
          ))
        : changes.length === 0
          ? <EmptyState isCompact title="No changes yet" description="Start editing to track changes." />
          : groups.map((group) => (
              <section key={group.selector} className="pd-changes__group">
                <h3 className="pd-changes__group-title"><code>{group.selector}</code><Badge label={String(group.changes.length)} /></h3>
                <ul>{group.changes.map((c) => <ChangeRow key={c.id} change={c} detail={relativeTime(c.timestamp)} onUndo={() => onUndo(c.id)} />)}</ul>
              </section>
            ))}
    </div>
  );
}
