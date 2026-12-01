import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { supabase, Account, CalendarRow, LinkRow, Plan, Profile } from "../lib/supabase";

export type AccountLite = Omit<Account, "busy" | "error">;

export interface AppData {
  profile: Profile;
  plan: Plan;
  accounts: AccountLite[];
  calendars: CalendarRow[];
  links: LinkRow[];
  reload: () => Promise<void>;
  toast: (msg: string) => void;
}

export const AppCtx = createContext<AppData | null>(null);

export function useApp(): AppData {
  const v = useContext(AppCtx);
  if (!v) throw new Error("useApp outside AppShell");
  return v;
}

export function effectivePlan(p: Profile): Plan {
  if (p.plan === "premium") return "premium";
  if (p.plan === "trial" && new Date(p.trial_ends_at).getTime() > Date.now()) return "trial";
  return "basic"; // "basic" is the Free plan
}

export function useAppLoader(userId: string | undefined) {
  const [data, setData] = useState<Omit<AppData, "reload" | "toast" | "plan"> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!userId) return;
    // profile is created by a database trigger on sign-up; retry briefly in case it's a fresh account
    let profile: Profile | null = null;
    for (let i = 0; i < 4 && !profile; i++) {
      const { data } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
      profile = data as Profile | null;
      if (!profile) await new Promise((r) => setTimeout(r, 600));
    }
    if (!profile) {
      setError("We couldn't load your account. Please refresh the page.");
      return;
    }
    const [acc, cal, links] = await Promise.all([
      supabase.from("connected_accounts").select("id,provider,email,label,color,status,last_error,show_details").order("created_at"),
      supabase.from("calendars").select("id,account_id,name,can_write,check_conflicts"),
      supabase.from("links").select("*").order("created_at"),
    ]);
    const accounts = (acc.data ?? []) as AccountLite[];
    const calendars = (cal.data ?? []) as CalendarRow[];
    let linkRows = (links.data ?? []) as LinkRow[];
    // A link loses its "add bookings to" calendar when that calendar is removed (e.g. disconnect and reconnect).
    // Without one, bookings get no calendar event, invite or Meet link, so point such links at a default calendar.
    const fallback = defaultWriteCalendar(profile, accounts, calendars);
    const orphans = fallback ? linkRows.filter((l) => !l.team_id && l.user_id === userId && !calendars.some((c) => c.id === l.write_calendar_id)) : [];
    if (fallback && orphans.length) {
      const { error: upErr } = await supabase.from("links").update({ write_calendar_id: fallback }).in("id", orphans.map((l) => l.id));
      if (!upErr) linkRows = linkRows.map((l) => (orphans.some((o) => o.id === l.id) ? { ...l, write_calendar_id: fallback } : l));
    }
    setData({ profile, accounts, calendars, links: linkRows });
  }, [userId]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { data, error, reload };
}

/** The calendar new bookings go into by default: the account matching the sign-in email, else the first one connected. */
export function defaultWriteCalendar(profile: Profile, accounts: AccountLite[], calendars: CalendarRow[]): string | null {
  const writable = calendars.filter((c) => c.can_write);
  const byAcc = (a: AccountLite | undefined) => (a ? writable.find((c) => c.account_id === a.id) : undefined);
  const ok = accounts.filter((a) => a.status !== "revoked");
  return (byAcc(ok.find((a) => a.email === profile.email)) ?? ok.map(byAcc).find(Boolean) ?? writable[0])?.id ?? null;
}

export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 2600);
    return () => clearTimeout(t);
  }, [msg]);
  return { msg, toast: setMsg };
}

/** Turn database rule errors (e.g. free-plan limits) into a readable sentence. */
export function friendlyError(msg: string) {
  return msg.replace(/^FREE_LIMIT_[A-Z]+:\s*/, "");
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}
