// Chat history, kept in this browser's localStorage (the API is stateless:
// the client sends the previous turns with every message).
import { useCallback } from "react";
import type { AgentSearch } from "./api";
import type { Retrieval } from "./retrieval";
import { useStored } from "./storage";

export interface Message {
  role: "user" | "assistant";
  content: string;
  searches?: AgentSearch[];
  retrieval?: Retrieval; // what this answer was retrieved with
  error?: boolean; // a failed turn: shown, but never sent back to the API
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  retrieval: Retrieval;
  messages: Message[];
}

export const newId = () =>
  (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`).slice(0, 18);

export const titleFrom = (text: string) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 60 ? `${t.slice(0, 57)}…` : t;
};

export function useConversations() {
  const [chats, setChats] = useStored<Conversation[]>("di.chats", []);

  const upsert = useCallback(
    // fn returns undefined to leave things as they are (e.g. the chat was deleted meanwhile).
    (id: string, fn: (c: Conversation | undefined) => Conversation | undefined) =>
      setChats((all) => {
        const current = all.find((c) => c.id === id);
        const next = fn(current);
        if (!next) return all;
        return [next, ...all.filter((c) => c.id !== id)].sort((a, b) => b.updatedAt - a.updatedAt);
      }),
    [setChats],
  );

  const rename = useCallback(
    (id: string, title: string) => setChats((all) => all.map((c) => (c.id === id ? { ...c, title } : c))),
    [setChats],
  );

  const remove = useCallback((id: string) => setChats((all) => all.filter((c) => c.id !== id)), [setChats]);

  return { chats, upsert, rename, remove };
}
