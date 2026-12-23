import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { importancePriority } from "../lib/progress";
import { useToday } from "../lib/useToday";
import type { NextIdea, NextProject, Task } from "../lib/types";
import type { TaskPageProps } from "../pages/pageProps";
import { useFolio } from "./context";
import { Menu, type MenuItem } from "./controls";
import { Icon } from "./Icon";
import { flyCard } from "./motion";
import { Odometer } from "./Odometer";
import { buildMarkMap, markHue } from "./progressParts";
import { useFolioStrings } from "./strings";

export type HeldIdeaDelete = (idea: NextIdea, message: string, alsoUndo?: () => void) => void;

/** A line of text that saves on leave, and follows the record while untouched. */
function useSynced(value: string): [string, (next: string) => void, () => boolean] {
  const [draft, setDraft] = useState(value);
  const dirty = useRef(false);
  const last = useRef(value);
  if (last.current !== value) {
    last.current = value;
    if (!dirty.current && draft !== value) setDraft(value);
  }
  return [
    draft,
    (next) => {
      dirty.current = true;
      setDraft(next);
    },
    () => {
      const was = dirty.current;
      dirty.current = false;
      return was;
    }
  ];
}

function IdeaRow({
  idea,
  no,
  flash,
  onUpdate,
  onPromote,
  onDelete,
  rowRef
}: {
  idea: NextIdea;
  no: number;
  flash: number;
  onUpdate: (idea: NextIdea, changes: Partial<NextIdea>) => void;
  onPromote: (idea: NextIdea, el: HTMLElement | null) => void;
  onDelete: (idea: NextIdea) => void;
  rowRef: (id: string, el: HTMLElement | null) => void;
}) {
  const { f } = useFolioStrings();
  const [title, setTitle, takeTitle] = useSynced(idea.title);
  const [note, setNote, takeNote] = useSynced(idea.note ?? "");
  const el = useRef<HTMLDivElement | null>(null);

  function commitTitle() {
    if (!takeTitle()) return;
    const clean = title.trim();
    setTitle(clean);
    takeTitle();
    if (clean !== idea.title) onUpdate(idea, { title: clean });
  }
  function commitNote() {
    if (!takeNote()) return;
    const clean = note.trim();
    if (clean !== (idea.note ?? "")) onUpdate(idea, { note: clean || null });
  }

  return (
    <div
      ref={(node) => {
        el.current = node;
        rowRef(idea.id, node);
      }}
      className={`f-irow${idea.note ? " has-note" : ""}`}
      data-idea-id={idea.id}
      style={{ animation: flash ? `f-flash${flash % 2 ? "A" : "B"} 1400ms ease-out 200ms` : undefined }}
    >
      <span className="f-num f-irow__no">{no}</span>
      <span className="f-irow__text">
        <input
          className="f-in f-irow__title"
          value={title}
          aria-label={f.ideas.addIdea}
          enterKeyHint="done"
          onChange={(event) => setTitle(event.target.value)}
          onBlur={commitTitle}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.blur();
            } else if (event.key === "Escape") {
              event.preventDefault();
              setTitle(idea.title);
              takeTitle();
              event.currentTarget.blur();
            }
          }}
        />
        <input
          className="f-in f-irow__note"
          value={note}
          placeholder={f.ideas.notePh}
          aria-label={f.ideas.notePh}
          onChange={(event) => setNote(event.target.value)}
          onBlur={commitNote}
          onKeyDown={(event) => {
            if ((event.key === "Enter" && !event.nativeEvent.isComposing) || event.key === "Escape") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
      </span>
      {/* The press leaves the focus in the row: losing it would fold these away before the click. */}
      <span className="f-irow__tools" onMouseDown={(event) => event.preventDefault()}>
        <button type="button" className="f-btn f-tool" aria-label={f.ideas.promote} title={f.ideas.promote} onClick={() => onPromote(idea, el.current)}>
          <Icon name="today" size={16} />
        </button>
        <button type="button" className="f-btn f-tool" aria-label={f.ideas.deleteIdea} title={f.ideas.deleteIdea} onClick={() => onDelete(idea)}>
          <Icon name="trash" size={16} />
        </button>
      </span>
    </div>
  );
}

function Group({
  group,
  hueVar,
  ideas,
  flash,
  focusName,
  onNameFocused,
  onRename,
  onDeleteGroup,
  onAdd,
  onUpdate,
  onPromote,
  onDelete,
  rowRef
}: {
  group: NextProject;
  /** The group's own hue for the colourful palette (a var(--f-h-…)). */
  hueVar: string;
  ideas: NextIdea[];
  flash: Map<string, number>;
  focusName: boolean;
  onNameFocused: () => void;
  onRename: (group: NextProject, name: string) => void;
  onDeleteGroup: (group: NextProject) => void;
  onAdd: (group: NextProject, title: string) => void;
  onUpdate: (idea: NextIdea, changes: Partial<NextIdea>) => void;
  onPromote: (idea: NextIdea, el: HTMLElement | null) => void;
  onDelete: (idea: NextIdea) => void;
  rowRef: (id: string, el: HTMLElement | null) => void;
}) {
  const { f } = useFolioStrings();
  const [name, setName, takeName] = useSynced(group.name);
  const [draft, setDraft] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const addRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!focusName) return;
    nameRef.current?.focus();
    nameRef.current?.select();
    onNameFocused();
  }, [focusName, onNameFocused]);

  function commitName() {
    if (!takeName()) return;
    const clean = name.trim();
    if (clean && clean !== group.name) onRename(group, clean);
    else setName(group.name), takeName();
  }
  function add() {
    const clean = draft.trim();
    if (!clean) return;
    onAdd(group, clean);
    setDraft("");
  }

  const items: MenuItem[] = [
    {
      label: f.ideas.rename,
      icon: "pen",
      onSelect: () =>
        window.setTimeout(() => {
          nameRef.current?.focus();
          nameRef.current?.select();
        }, 0)
    },
    {
      label: confirm ? f.ideas.confirmDelete : f.ideas.deleteGroup,
      icon: "trash",
      hint: confirm ? f.ideas.deleteGroupHint(ideas.length) : undefined,
      danger: true,
      strong: confirm,
      separatorBefore: true,
      keepOpen: !confirm,
      onSelect: () => {
        if (!confirm) {
          setConfirm(true);
          return;
        }
        setConfirm(false);
        onDeleteGroup(group);
      }
    }
  ];

  return (
    <section className="f-igroup f-land" aria-label={group.name} style={{ "--f-ph": hueVar } as CSSProperties}>
      <div className="f-igroup__head">
        <input
          ref={nameRef}
          className="f-in f-igroup__name"
          value={name}
          placeholder={f.ideas.groupPh}
          aria-label={f.ideas.groupPh}
          onChange={(event) => setName(event.target.value)}
          onBlur={commitName}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.blur();
              addRef.current?.focus();
            } else if (event.key === "Escape") {
              setName(group.name);
              takeName();
              event.currentTarget.blur();
            }
          }}
        />
        <span className="f-num f-small f-muted">
          <Odometer value={ideas.length} digits={1} />
        </span>
        <button
          ref={moreRef}
          type="button"
          className="f-btn f-tool"
          aria-label={f.ideas.groupActions}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => {
            setConfirm(false);
            setMenuOpen((v) => !v);
          }}
        >
          <Icon name="more" size={17} />
        </button>
        {menuOpen ? (
          <Menu
            anchor={moreRef.current}
            label={f.ideas.groupActions}
            items={items}
            width={200}
            align="end"
            onClose={() => {
              setMenuOpen(false);
              setConfirm(false);
            }}
          />
        ) : null}
      </div>
      {ideas.map((idea, i) => (
        <IdeaRow
          key={idea.id}
          idea={idea}
          no={i + 1}
          flash={flash.get(idea.id) ?? 0}
          onUpdate={onUpdate}
          onPromote={onPromote}
          onDelete={onDelete}
          rowRef={rowRef}
        />
      ))}
      <label className="f-igroup__add">
        <Icon name="plus" size={16} />
        <input
          ref={addRef}
          className="f-in"
          value={draft}
          placeholder={f.ideas.addIdea}
          aria-label={f.ideas.addIdea}
          enterKeyHint="done"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              add();
            } else if (event.key === "Escape") {
              setDraft("");
              event.currentTarget.blur();
            }
          }}
        />
        <button
          type="button"
          className="f-btn f-minib f-press"
          onClick={add}
          disabled={!draft.trim()}
          style={{ opacity: draft.trim() ? 1 : 0, transform: `scale(${draft.trim() ? 1 : 0.9})` }}
        >
          {f.ideas.add}
        </button>
      </label>
    </section>
  );
}

export function FolioIdeas(props: TaskPageProps & { initialIdeaId: string | null; onDeleteIdeaHeld: HeldIdeaDelete }) {
  const { f } = useFolioStrings();
  const { wide, purgeTask, navEl } = useFolio();
  const today = useToday();
  const { nextProjects, nextIdeas, onCreateNextProject, onUpdateNextProject, onDeleteNextProject, onCreateNextIdea, onUpdateNextIdea, onCreateTask, onDeleteIdeaHeld, initialIdeaId } = props;
  const rows = useRef(new Map<string, HTMLElement>());
  const rowRef = (id: string, el: HTMLElement | null) => {
    if (el) rows.current.set(id, el);
    else rows.current.delete(id);
  };
  const [flash, setFlash] = useState(() => new Map<string, number>());
  const bump = (id: string) => setFlash((current) => new Map(current).set(id, (current.get(id) ?? 0) + 1));
  const [focusGroup, setFocusGroup] = useState<string | null>(null);

  const byGroup = useMemo(() => {
    const map = new Map<string, NextIdea[]>();
    for (const idea of nextIdeas) {
      const list = map.get(idea.next_project_id);
      if (list) list.push(idea);
      else map.set(idea.next_project_id, [idea]);
    }
    return map;
  }, [nextIdeas]);

  // A search result lands here on its idea.
  useLayoutEffect(() => {
    if (!initialIdeaId) return;
    const frame = requestAnimationFrame(() => {
      const el = rows.current.get(initialIdeaId);
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
      el.querySelector<HTMLInputElement>(".f-irow__title")?.focus({ preventScroll: true });
      bump(initialIdeaId);
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialIdeaId]);

  function newGroup() {
    const id = onCreateNextProject(f.ideas.newGroup);
    setFocusGroup(id);
  }

  function addIdea(group: NextProject, title: string) {
    onCreateNextIdea({ next_project_id: group.id, title, note: null, sort_order: Date.now(), extra_json: null });
  }

  function promote(idea: NextIdea, el: HTMLElement | null) {
    // On a phone with the drawer the nav is out of sight: its button catches the card.
    const target = (wide ? null : document.querySelector<HTMLElement>(".f-topbar__menu")) ?? navEl("today");
    flyCard(el, target, idea.title || f.untitled, -1, { x: 40, y: 22 });
    const id = onCreateTask({
      title: idea.title || f.untitled,
      project_id: null,
      status: "todo",
      priority: importancePriority(2),
      start_date: today,
      notes: idea.note ?? null,
      extra_json: JSON.stringify({ importance: 2, progress_percent: 0 })
    });
    onDeleteIdeaHeld(idea, f.ideas.promoted, () => purgeTask({ id, version: 1 } as Task));
  }

  const ideaCount = nextIdeas.length;
  const eyebrow = f.ideas.eyebrow(ideaCount, nextProjects.length);

  // Each group keeps a colour of its own, the way projects do.
  const groupMarks = useMemo(() => buildMarkMap(nextProjects), [nextProjects]);

  return (
    <main className="page-content f-page f-ideas">
      <header className="f-head">
        <div className="f-head__text">
          <span className="f-eyebrow">
            <span className="f-num f-eyebrow__num">
              <Odometer value={ideaCount} digits={1} />
            </span>
            {eyebrow[1]}
            <span className="f-num f-eyebrow__num">
              <Odometer value={nextProjects.length} digits={1} />
            </span>
            {eyebrow[3]}
          </span>
          <h1 className="f-h1">{f.nav.next}</h1>
        </div>
        <span className="f-flex" />
        <button type="button" className="f-btn f-inkb f-press f-head__add" aria-label={f.ideas.newGroup} onClick={newGroup}>
          <Icon name="plus" size={16} stroke={2.2} />
          <span>{f.ideas.newGroup}</span>
        </button>
      </header>

      {nextProjects.length ? (
        <div className="f-iboard" aria-label={f.ideas.boardAria}>
          {nextProjects.map((group) => (
            <Group
              key={group.id}
              group={group}
              hueVar={`var(--f-h-${markHue(groupMarks.get(group.id) ?? "ink") ?? "violet"})`}
              ideas={byGroup.get(group.id) ?? []}
              flash={flash}
              focusName={focusGroup === group.id}
              onNameFocused={() => setFocusGroup(null)}
              onRename={(g, name) => onUpdateNextProject(g, { name })}
              onDeleteGroup={onDeleteNextProject}
              onAdd={addIdea}
              onUpdate={onUpdateNextIdea}
              onPromote={promote}
              onDelete={(idea) => onDeleteIdeaHeld(idea, f.ideas.deleted)}
              rowRef={rowRef}
            />
          ))}
        </div>
      ) : (
        <p className="f-empty">{f.ideas.empty}</p>
      )}

      {wide ? (
        <div className="f-keys" aria-hidden="true">
          <span>
            {f.ideas.hintPromote}
            <Icon name="today" size={14} className="f-text" />
            {f.ideas.hintPromoteTail}
          </span>
          <span>
            <Icon name="trash" size={14} className="f-text" />
            {f.ideas.hintDelete}
          </span>
          <span>
            <kbd>{f.today.enter}</kbd> {f.ideas.hintEnter}
          </span>
          <span>{f.ideas.hintInline}</span>
        </div>
      ) : null}
    </main>
  );
}
