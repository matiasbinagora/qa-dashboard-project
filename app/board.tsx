"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, Check, CodeXml, Layers, ListChecks, Palette, Pencil, Plus, Search, Sunrise, Tag, Users, X } from "lucide-react";
import { categories, filters, validate, visibleTasks, type Change, type Draft, type Filter, type Task } from "../lib/tasks";
import { updateTask } from "./actions";

const icons = { General: Tag, Product: Layers, Design: Palette, Engineering: CodeXml, Team: Users };

function Today() {
  const [date, setDate] = useState("");
  useEffect(() => {
    const format = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" });
    const refresh = () => setDate(format.format(new Date()));
    refresh();
    const timer = setInterval(refresh, 60000);
    return () => clearInterval(timer);
  }, []);
  return <span className="date"><CalendarDays size={17}/>{date}</span>;
}

export default function Board({ initial }: { initial: Task[] }) {
  const [tasks, setTasks] = useState(initial);
  const [filter, setFilter] = useState<Filter>("All");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Task | null>(null);
  const [draft, setDraft] = useState<Draft>({ title: "", category: "General" });
  const [busy, setBusy] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const rows = visibleTasks(tasks, filter, search);
  const completed = tasks.filter(t => t.done).length;
  const counts = { All: tasks.length, Open: tasks.length - completed, Completed: completed };

  function open(task?: Task) {
    setError("");
    setFormOpen(true);
    setEditing(task ?? null);
    setDraft({title: task?.title ?? "", category: task?.category ?? "General"});
    dialog.current?.showModal();
    titleField.current?.focus();
  }

  async function save(change: Change) {
    setBusy(true);
    setError("");
    try {
      const result = await updateTask(change);
      if (!result.tasks) {
        setError(result.error);
        return;
      }
      setTasks(result.tasks);
      if (change.type === "create") {
        setFilter("All");
        setSearch("");
      }
      dialog.current?.close();
    } catch {
      setError("Could not confirm the change. Reload and try again.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <header><div className="bar">
      <div className="brand"><Sunrise size={32} strokeWidth={2.4}/>Daymark</div>
      <Today/>
    </div></header>
    <main>
      <section className="hero" aria-label="Task progress">
        <h1>My tasks</h1>
        <p aria-live="polite">{counts.Open} open <span>·</span> {completed} completed</p>
        <progress aria-label="Completed tasks" value={completed} max={tasks.length || 1}/>
      </section>
      <div className="tools">
        <div className="filters" role="group" aria-label="Filter tasks">
          {filters.map(name => <button key={name} aria-pressed={filter === name}
            onClick={() => setFilter(name)}>{name}<span>{counts[name]}</span></button>)}
        </div>
        <label className="search"><Search size={18}/><input type="search" value={search} aria-label="Search tasks" placeholder="Search tasks" onChange={e => setSearch(e.target.value)}/></label>
        <button className="primary" disabled={busy} onClick={() => open()}><Plus size={19}/>New task</button>
      </div>
      {!formOpen && error && <p role="alert">{error}</p>}
      {rows.length ? <ul aria-label="Tasks">
        {rows.map(task => {
          const Icon = icons[task.category];
          return <li key={task.id}>
            <label className="task">
              <input type="checkbox" checked={task.done} disabled={busy} onChange={() => save({ type:"status", id: task.id, done: !task.done })}/>
              <span className="box"><Check size={15} strokeWidth={3}/></span>
              <span className="title">{task.title}</span>
            </label>
            <span className={"tag " + task.category}><Icon size={14}/>{task.category}</span>
            <button className="icon" disabled={busy} aria-label={"Edit " + task.title} onClick={() => open(task)}><Pencil size={16}/></button>
          </li>;
        })}
      </ul> : <section className="empty">
        <ListChecks size={36}/>
        <h2>{search.trim() ? "No matching tasks" : filter === "All" ? "No tasks yet" : "No " + filter.toLowerCase() + " tasks"}</h2>
        {search || filter !== "All" ? <button onClick={() => {setSearch("");setFilter("All");}}>Show all tasks</button> : <button onClick={() => open()}>Create your first task</button>}
      </section>}
    </main>
    <dialog ref={dialog} aria-labelledby="heading" onCancel={e => { if (busy) e.preventDefault(); }} onClose={() => {setFormOpen(false);setError("");}}>
      <form onSubmit={event => {
        event.preventDefault();
        const message = validate(draft);
        if (message) { setError(message); titleField.current?.focus(); return; }
        save(editing ? {type:"edit", id:editing.id, draft} : {type:"create", draft});
      }}>
        <div className="dialogHead">
          <h2 id="heading">{editing ? "Edit task" : "New task"}</h2>
          <button className="icon" type="button" aria-label="Close" disabled={busy} onClick={() => dialog.current?.close()}><X size={20}/></button>
        </div>
        <label>Task title
          <input ref={titleField} maxLength={120} value={draft.title} placeholder="What needs to be done?" onChange={e => {setError(""); setDraft({...draft,title:e.target.value});}}/>
        </label>
        <label>Category
          <select value={draft.category} onChange={e => setDraft({...draft,category:e.target.value as Draft["category"]})}>
            {categories.map(category => <option key={category}>{category}</option>)}
          </select>
        </label>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary" disabled={busy}>{editing ? "Save changes" : "Create task"}</button>
        </footer>
      </form>
    </dialog>
  </>;
}
