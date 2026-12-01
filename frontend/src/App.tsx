import { useCallback, useEffect, useState } from "react";
import { api, type DocumentInfo } from "./api";
import { useConversations, type Conversation } from "./chats";
import { Confirm } from "./components/Modal";
import { Panel, type PanelContent } from "./components/Panel";
import { Sidebar } from "./components/Sidebar";
import { go, useDocuments, useIsMobile, useRoute } from "./hooks";
import { Chat } from "./pages/Chat";
import { Documents, type UploadNote } from "./pages/Documents";
import { Search, type SearchState } from "./pages/Search";
import { DEFAULT_RETRIEVAL, isValid, type Retrieval } from "./retrieval";
import { useStored } from "./storage";

type Theme = "dark" | "light";
type Pending = { title: string; body: string; action: string; run: () => void };

export default function App() {
  const route = useRoute();
  const mobile = useIsMobile();
  const { docs, error: docsError, refresh } = useDocuments();
  const { chats, upsert, rename, remove } = useConversations();

  const [theme, setTheme] = useStored<Theme>("di.theme", "dark");
  const [collapsed, setCollapsed] = useStored("di.sidebarCollapsed", false);
  const [drawer, setDrawer] = useState(false); // mobile sidebar
  const [stored, setRetrieval] = useStored<Retrieval>("di.retrieval", DEFAULT_RETRIEVAL);
  const retrieval = isValid(stored) ? stored : DEFAULT_RETRIEVAL;
  const [panel, setPanel] = useState<PanelContent | null>(null);
  const [pending, setPendingSet] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState<SearchState>({ q: "", k: 5, results: null });
  const [uploads, setUploads] = useState<UploadNote[]>([]);
  const [confirm, setConfirm] = useState<Pending | null>(null);
  const [apiState, setApiState] = useState<"ok" | "down" | "unknown">("unknown");

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const [apiCheckedAt, setApiCheckedAt] = useState<Date | null>(null);
  const checkApi = useCallback(
    () =>
      api
        .health()
        .then(() => setApiState("ok"))
        .catch(() => setApiState("down"))
        .finally(() => setApiCheckedAt(new Date())),
    [],
  );
  useEffect(() => {
    checkApi();
    const t = setInterval(checkApi, 15000);
    return () => clearInterval(t);
  }, [checkApi]);

  // The panel belongs to the page it was opened from.
  const routeKey = route.page === "chat" ? `chat/${route.id ?? ""}` : route.page;
  useEffect(() => {
    setPanel(null);
    setDrawer(false);
  }, [routeKey]);

  const setPending = useCallback((id: string, on: boolean) => {
    setPendingSet((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  }, []);

  const upload = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      if (route.page !== "documents") go("/documents");
      for (const f of files) {
        const id = `${Date.now()}-${Math.random()}`;
        try {
          const r = await api.upload(f);
          setUploads((u) => [{ id, name: f.name, ok: true, text: `queued (${r.file_id.slice(0, 8)}…)` }, ...u]);
        } catch (e) {
          setUploads((u) => [{ id, name: f.name, ok: false, text: (e as Error).message }, ...u]);
        }
      }
      refresh();
    },
    [route.page, refresh],
  );

  const toggleActive = useCallback(
    async (d: DocumentInfo) => {
      try {
        await (d.active ? api.deactivate(d.file_id) : api.activate(d.file_id));
      } catch (e) {
        alert((e as Error).message);
      }
      refresh();
    },
    [refresh],
  );

  const askDelete = useCallback(
    (d: DocumentInfo) =>
      setConfirm({
        title: "Delete document?",
        body: `“${d.original_name ?? d.file_id}” will be deleted with its chunks and embeddings. This can't be undone.`,
        action: "Delete",
        run: async () => {
          try {
            await api.remove(d.file_id);
            setPanel((p) => (p?.kind === "document" && p.fileId === d.file_id ? null : p));
          } catch (e) {
            alert((e as Error).message);
          }
          refresh();
        },
      }),
    [refresh],
  );

  const askDeleteChat = useCallback(
    (c: Conversation) =>
      setConfirm({
        title: "Delete chat?",
        body: `“${c.title}” will be removed from this browser.`,
        action: "Delete",
        run: () => {
          remove(c.id);
          if (route.page === "chat" && route.id === c.id) go("/");
        },
      }),
    [remove, route],
  );

  const sidebarCollapsed = mobile ? !drawer : collapsed;
  const openMenu = () => setDrawer(true);

  return (
    <div className="app">
      <Sidebar
        route={route}
        collapsed={sidebarCollapsed}
        onToggle={() => (mobile ? setDrawer(false) : setCollapsed((c) => !c))}
        chats={chats}
        onRename={rename}
        onDelete={askDeleteChat}
        theme={theme}
        onTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
        apiState={apiState}
        apiCheckedAt={apiCheckedAt}
        onCheckApi={checkApi}
        onNavigate={() => setDrawer(false)}
      />
      {mobile && drawer && <div className="scrim" onClick={() => setDrawer(false)} />}

      <main className="main">
        <div className="split">
          {route.page === "chat" && (
            <Chat
              chat={chats.find((c) => c.id === route.id)}
              routeId={route.id}
              retrieval={retrieval}
              setRetrieval={setRetrieval}
              upsert={upsert}
              pending={pending}
              setPending={setPending}
              docs={docs}
              openPanel={setPanel}
              onUpload={upload}
              onMenu={openMenu}
            />
          )}
          {route.page === "search" && (
            <Search
              state={search}
              setState={setSearch}
              retrieval={retrieval}
              setRetrieval={setRetrieval}
              openPanel={setPanel}
              selected={panel}
              onMenu={openMenu}
            />
          )}
          {route.page === "documents" && (
            <Documents
              docs={docs}
              error={docsError}
              refresh={refresh}
              uploads={uploads}
              dismissUpload={(id) => setUploads((u) => u.filter((x) => x.id !== id))}
              onUpload={upload}
              onToggleActive={toggleActive}
              onDelete={askDelete}
              openPanel={setPanel}
              selected={panel}
              onMenu={openMenu}
            />
          )}
          {panel && (
            <Panel
              content={panel}
              docs={docs}
              onClose={() => setPanel(null)}
              onOpen={setPanel}
              onToggleActive={toggleActive}
              onDelete={askDelete}
            />
          )}
        </div>
      </main>

      {confirm && (
        <Confirm
          title={confirm.title}
          body={confirm.body}
          action={confirm.action}
          onConfirm={confirm.run}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
