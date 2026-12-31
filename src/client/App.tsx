import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from "motion/react";
import { BUCKET_LABEL, type Bucket, type Task } from "./lib/api";
import { addTasks, boot, editTask, logout, moveTask, rankTask, removeTask, toast, useStore } from "./lib/store";
import { Ambient } from "./components/Ambient";
import { Header } from "./components/Header";
import { Composer } from "./components/Composer";
import { Filters, type Filter } from "./components/Filters";
import { TaskCard } from "./components/TaskCard";
import { HeaderSkeleton, Skeleton } from "./components/Skeleton";
import { Toast } from "./components/Toast";
import { AiSheet, type AiRequest } from "./components/AiSheet";
import { LoginSheet } from "./components/LoginSheet";
import { Inbox } from "./components/Icons";

const byRank = (a: Task, b: Task) => a.rank - b.rank;
const recentlyFinishedFirst = (a: Task, b: Task) => b.updated_at - a.updated_at;
const HINT_KEY = "flick:hinted";

export function App() {
  const { phase, user, tasks, toast: currentToast } = useStore();
  const [filter, setFilter] = useState<Filter>("now");
  const [ai, setAi] = useState<AiRequest | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [nudge] = useState(() => {
    try {
      return !localStorage.getItem(HINT_KEY);
    } catch {
      return false;
    }
  });

  useEffect(() => {
    void boot();
    if (new URLSearchParams(location.search).get("login") === "failed") {
      toast("ログインできませんでした");
      history.replaceState(null, "", "/");
    }
  }, []);

  useEffect(() => {
    if (nudge && tasks.length) {
      try {
        localStorage.setItem(HINT_KEY, "1");
      } catch {
        /* ignore */
      }
    }
  }, [nudge, tasks.length]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { now: 0, later: 0, someday: 0, other: 0, done: 0 };
    for (const t of tasks) c[t.done ? "done" : t.bucket]++;
    return c;
  }, [tasks]);

  const visible = useMemo(
    () =>
      filter === "done"
        ? tasks.filter((t) => t.done).sort(recentlyFinishedFirst)
        : tasks.filter((t) => !t.done && t.bucket === filter).sort(byRank),
    [tasks, filter],
  );

  // New memos land in the open tab's bucket ("今すぐ" while viewing finished tasks).
  const target: Bucket = filter === "done" ? "now" : filter;

  /** Moves a task to index `to` of the open tab, ranking it between its new neighbours. */
  const reorder = (task: Task, to: number) => {
    const rest = visible.filter((t) => t.id !== task.id);
    to = Math.max(0, Math.min(rest.length, to));
    if (to === visible.indexOf(task)) return;
    const above = rest[to - 1];
    const below = rest[to];
    const rank = above && below ? (above.rank + below.rank) / 2 : above ? above.rank + 1 : below ? below.rank - 1 : task.rank;
    rankTask(task.id, rank);
  };

  const requestAi = (req: AiRequest) => (user ? setAi(req) : setLoginOpen(true));

  return (
    <MotionConfig reducedMotion="user">
      <Ambient />
      <main className="app">
        {phase === "loading" ? (
          <HeaderSkeleton />
        ) : (
          <Header user={user} onLogin={() => setLoginOpen(true)} onLogout={() => void logout()} />
        )}
        <Composer
          onSubmit={(text) => addTasks([text], target)}
          onAi={(text, clear) => requestAi({ text, bucket: target, onAdded: clear })}
        />
        <AnimatePresence mode="wait" initial={false}>
          {phase === "loading" ? (
            <Skeleton key="skeleton" />
          ) : (
            <motion.section
              key="content"
              initial={{ opacity: 0, filter: "blur(8px)" }}
              animate={{ opacity: 1, filter: "blur(0px)" }}
              transition={{ duration: 0.35 }}
            >
              <Filters value={filter} counts={counts} onChange={setFilter} />
              <LayoutGroup>
                <ul className="list" aria-label="タスク">
                  <AnimatePresence initial={false} mode="popLayout">
                    {visible.map((task, i) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        nudge={nudge && i === 0}
                        onReorder={filter === "done" ? undefined : (to) => reorder(task, to)}
                        onNudge={filter === "done" ? undefined : (by) => reorder(task, i + by)}
                        onMove={(b) => moveTask(task.id, { bucket: b, done: false }, `「${BUCKET_LABEL[b]}」に移動しました`)}
                        onDone={() => moveTask(task.id, { done: true }, "完了しました")}
                        onRestore={() =>
                          moveTask(task.id, { done: false }, `「${BUCKET_LABEL[task.bucket]}」に戻しました`)
                        }
                        onDelete={() => removeTask(task.id)}
                        onEdit={(text) => editTask(task.id, text)}
                        onDropTo={(f) =>
                          f === "done"
                            ? moveTask(task.id, { done: true }, "完了しました")
                            : moveTask(task.id, { bucket: f, done: false }, `「${BUCKET_LABEL[f]}」に移動しました`)
                        }
                      />
                    ))}
                  </AnimatePresence>
                </ul>
              </LayoutGroup>
              <AnimatePresence>
                {visible.length === 0 && (
                  <motion.div
                    className="empty"
                    data-testid="empty"
                    aria-label="タスクなし"
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    transition={{ type: "spring", stiffness: 300, damping: 24 }}
                  >
                    <motion.div
                      className="empty-orb glass"
                      animate={{ y: [0, -6, 0] }}
                      transition={{ repeat: Infinity, duration: 3.2, ease: "easeInOut" }}
                    >
                      <Inbox />
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.section>
          )}
        </AnimatePresence>
      </main>
      <AiSheet request={ai} onClose={() => setAi(null)} onAdd={(texts) => ai && addTasks(texts, ai.bucket)} />
      <LoginSheet open={loginOpen} onClose={() => setLoginOpen(false)} />
      <Toast toast={currentToast} />
    </MotionConfig>
  );
}
