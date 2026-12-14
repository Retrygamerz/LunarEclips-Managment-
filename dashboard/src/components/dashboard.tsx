"use client";

import {
  Activity, ArrowLeft, Check, ChevronDown, CircleHelp, ClipboardList, Gamepad2, LogOut,
  Megaphone, MessageSquareText, Save, Server, Settings2, Shield, ShieldAlert, Swords, Ticket, Users, X
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { API_URL, apiFetch } from "@/lib/api";

type Guild = { id: string; name: string; icon: string | null };
type Channel = { id: string; name: string; type: number };
type Role = { id: string; name: string; color: string };
type Category = { id: string; label: string; emoji?: string; description?: string };
type Configuration = {
  guildId: string;
  modules: {
    moderation: boolean; automod: boolean; tickets: boolean;
    welcome: boolean; autoRole: boolean; minecraftStatus: boolean;
    security: boolean; recruitment: boolean; broadcasts: boolean; teamOps: boolean;
  };
  moderation: { modLogChannelId: string; messageLogChannelId: string };
  automod: {
    enabled: boolean; blockedPatterns: string[]; sensitivity: number; maxMessages: number;
    intervalSeconds: number; blockLinks: boolean; allowedDomains: string[];
  };
  tickets: {
    setupChannelId: string; categoryChannelId: string; staffRoleId: string; logChannelId: string;
    title: string; description: string; color: string; imageUrl: string; buttonLabel: string;
    buttonStyle: "Primary" | "Secondary" | "Success"; categories: Category[];
  };
  welcome: { channelId: string; title: string; description: string; imageUrl: string };
  autoRole: { roleIds: string[] };
  minecraft: {
    host: string; displayHost: string; port: number; statusChannelId: string;
    refreshIntervalSeconds: number; whitelistEnabled: boolean;
  };
  security: { enabled: boolean; logChannelId: string; whitelistUserIds: string[]; shields: string[] };
  recruitment: {
    teamRoleId: string; recruiterRoleIds: string[]; permissionRoleIds: string[];
    whitelistUserIds: string[]; logChannelId: string; welcomeTemplate: string;
    tierRoles: { roleId: string; count: number }[];
  };
  broadcasts: {
    enabled: boolean; logChannelId: string; timezone: string;
    templates: { name: string; content: string }[];
  };
  teamOps: {
    enabled: boolean; teamRoleId: string; logChannelId: string; attendanceLogChannelId: string; pdChannelId: string;
    warRoomCategoryId: string; operatorWhitelistUserIds: string[]; promotionRoleIds: string[];
    stickyRoleId: string; pdBlacklistRoleIds: string[]; protectedRoleIds: string[];
    warpTemplates: { name: string; content: string }[]; priorityUserIds: string[];
  };
};
type User = { id: string; username: string; globalName: string | null; avatar: string | null };
type BackendHealth = { status: string; database: string; discord: string };
type Infraction = { _id: string; userId: string; moderatorId: string; type: string; reason: string; createdAt: string };
type WhitelistRequest = { _id: string; discordUserId: string; minecraftUsername: string; status: string; createdAt: string };
type Campaign = { _id: string; roleId: string; status: string; scheduledAt: string; attemptedCount: number; deliveredCount: number; failedCount: number };
type TeamSessionView = { _id: string; kind: string; status: string; startedAt: string; participantIds: string[] };
type ClanOpsData = { recruitment: { _id: string; count: number }[]; campaigns: Campaign[]; sessions: TeamSessionView[] };
type Section = "overview" | "moderation" | "automod" | "tickets" | "welcome" | "autoRole" | "minecraft" | "activity" | "clanOps";

const emptyConfig = (guildId: string): Configuration => ({
  guildId,
  modules: { moderation: true, automod: true, tickets: true, welcome: false, autoRole: false, minecraftStatus: false, security: false, recruitment: true, broadcasts: true, teamOps: true },
  moderation: { modLogChannelId: "", messageLogChannelId: "" },
  automod: { enabled: true, blockedPatterns: [], sensitivity: 3, maxMessages: 5, intervalSeconds: 7, blockLinks: false, allowedDomains: [] },
  tickets: {
    setupChannelId: "", categoryChannelId: "", staffRoleId: "", logChannelId: "",
    title: "Need a hand?", description: "Choose a category below to open a private support ticket.",
    color: "#5865F2", imageUrl: "", buttonLabel: "Open a ticket", buttonStyle: "Primary",
    categories: [
      { id: "general", label: "General Support", emoji: "💬", description: "Help with general questions" },
      { id: "report", label: "Player Report", emoji: "🛡️", description: "Report a player or incident" },
      { id: "appeal", label: "SMP Appeal", emoji: "📜", description: "Appeal a moderation action" }
    ]
  },
  welcome: { channelId: "", title: "Welcome to {server}!", description: "Welcome {user}! You are member #{memberCount}.", imageUrl: "" },
  autoRole: { roleIds: [] },
  minecraft: { host: "", displayHost: "", port: 25565, statusChannelId: "", refreshIntervalSeconds: 60, whitelistEnabled: false },
  security: { enabled: false, logChannelId: "", whitelistUserIds: [], shields: [] },
  recruitment: { teamRoleId: "", recruiterRoleIds: [], permissionRoleIds: [], whitelistUserIds: [], logChannelId: "", welcomeTemplate: "Welcome {user}! Recruited by {recruiter}.", tierRoles: [] },
  broadcasts: { enabled: true, logChannelId: "", timezone: "Asia/Kolkata", templates: [] },
  teamOps: { enabled: true, teamRoleId: "", logChannelId: "", attendanceLogChannelId: "", pdChannelId: "", warRoomCategoryId: "", operatorWhitelistUserIds: [], promotionRoleIds: [], stickyRoleId: "", pdBlacklistRoleIds: [], protectedRoleIds: [], warpTemplates: [], priorityUserIds: [] }
});

const navItems: { id: Section; label: string; icon: typeof Activity }[] = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "moderation", label: "Moderation", icon: Shield },
  { id: "automod", label: "AutoMod", icon: ShieldAlert },
  { id: "tickets", label: "Ticket panel", icon: Ticket },
  { id: "welcome", label: "Welcome", icon: MessageSquareText },
  { id: "autoRole", label: "Auto-role", icon: Users },
  { id: "minecraft", label: "Minecraft", icon: Gamepad2 },
  { id: "activity", label: "Activity", icon: ClipboardList },
  { id: "clanOps", label: "Clan ops", icon: Swords }
];

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return <button type="button" aria-label={label} aria-pressed={checked} onClick={() => onChange(!checked)} className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? "bg-mint" : "bg-slate-700"}`}>
    <span className={`absolute top-1 h-4 w-4 rounded-full bg-white transition ${checked ? "left-6" : "left-1"}`} />
  </button>;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="block space-y-2"><span className="flex items-center gap-2 text-sm font-medium">{label}{hint && <span className="text-xs font-normal text-muted">{hint}</span>}</span>{children}</label>;
}

function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`w-full rounded-xl border border-line bg-ink px-3.5 py-3 text-sm outline-none transition placeholder:text-slate-600 focus:border-mint/60 ${props.className ?? ""}`} />;
}

function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`w-full resize-y rounded-xl border border-line bg-ink px-3.5 py-3 text-sm leading-6 outline-none transition placeholder:text-slate-600 focus:border-mint/60 ${props.className ?? ""}`} />;
}

function Select({ value, options, onChange, label }: { value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; label: string }) {
  return <div className="relative"><select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} className="w-full appearance-none rounded-xl border border-line bg-ink px-3.5 py-3 pr-9 text-sm text-slate-200 outline-none focus:border-mint/60">
    <option value="">Not configured</option>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select><ChevronDown size={16} className="pointer-events-none absolute right-3 top-3.5 text-muted" /></div>;
}

function ToggleRow({ title, detail, checked, onChange }: { title: string; detail: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <div className="flex items-center justify-between gap-5 rounded-xl border border-line bg-ink/60 px-4 py-4"><div><p className="text-sm font-medium">{title}</p><p className="mt-1 text-xs leading-5 text-muted">{detail}</p></div><Switch label={title} checked={checked} onChange={onChange} /></div>;
}

function Panel({ title, description, children, className = "" }: { title: string; description?: string; children: React.ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-panel p-5 sm:p-6 ${className}`}><div className="mb-5"><h2 className="font-semibold">{title}</h2>{description && <p className="mt-1.5 text-sm text-muted">{description}</p>}</div>{children}</section>;
}

export default function Dashboard() {
  const [user, setUser] = useState<User | null>(null);
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [guildId, setGuildId] = useState("");
  const [config, setConfig] = useState<Configuration | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [infractions, setInfractions] = useState<Infraction[]>([]);
  const [requests, setRequests] = useState<WhitelistRequest[]>([]);
  const [clanOps, setClanOps] = useState<ClanOpsData>({ recruitment: [], campaigns: [], sessions: [] });
  const [campaignRoleId, setCampaignRoleId] = useState("");
  const [campaignContent, setCampaignContent] = useState("");
  const [campaignSchedule, setCampaignSchedule] = useState("");
  const [section, setSection] = useState<Section>("overview");
  const [loading, setLoading] = useState(true);
  const [health, setHealth] = useState<BackendHealth | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const channelOptions = useMemo(() => channels.filter((channel) => channel.type !== 4).map((channel) => ({ value: channel.id, label: `#${channel.name}` })), [channels]);
  const categoryChannelOptions = useMemo(() => channels.filter((channel) => channel.type === 4).map((channel) => ({ value: channel.id, label: channel.name })), [channels]);
  const roleOptions = useMemo(() => roles.map((role) => ({ value: role.id, label: role.name })), [roles]);
  const currentGuild = guilds.find((guild) => guild.id === guildId);

  const loadGuildData = useCallback(async (id: string) => {
    setLoading(true);
    setError("");
    try {
      const [configResult, resources, infractionResult, whitelistResult, clanOpsResult] = await Promise.all([
        apiFetch<{ config: Configuration }>(`/api/guilds/${id}/config`),
        apiFetch<{ channels: Channel[]; roles: Role[] }>(`/api/guilds/${id}/resources`),
        apiFetch<{ infractions: Infraction[] }>(`/api/guilds/${id}/infractions?limit=50`),
        apiFetch<{ requests: WhitelistRequest[] }>(`/api/guilds/${id}/whitelist`),
        apiFetch<ClanOpsData>(`/api/guilds/${id}/clan-ops`)
      ]);
      const defaults = emptyConfig(id);
      const saved = configResult.config;
      setConfig({
        ...defaults,
        ...saved,
        modules: { ...defaults.modules, ...saved.modules },
        welcome: { ...defaults.welcome, ...saved.welcome },
        autoRole: { ...defaults.autoRole, ...saved.autoRole },
        minecraft: { ...defaults.minecraft, ...saved.minecraft },
        security: { ...defaults.security, ...(saved.security ?? {}) },
        recruitment: { ...defaults.recruitment, ...(saved.recruitment ?? {}) },
        broadcasts: { ...defaults.broadcasts, ...(saved.broadcasts ?? {}) },
        teamOps: { ...defaults.teamOps, ...(saved.teamOps ?? {}) }
      });
      setChannels(resources.channels);
      setRoles(resources.roles);
      setInfractions(infractionResult.infractions);
      setRequests(whitelistResult.requests);
      setClanOps(clanOpsResult);
      if (!campaignRoleId && resources.roles[0]) setCampaignRoleId(resources.roles[0].id);
    } catch (loadError) {
      setError(getErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    apiFetch<{ user: User; guilds: Guild[] }>("/api/auth/me")
      .then(({ user: account, guilds: available }) => {
        setUser(account);
        setGuilds(available);
        if (available[0]) setGuildId(available[0].id);
      })
      .catch((authError: unknown) => setError(getErrorMessage(authError)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    let active = true;
    const checkHealth = async () => {
      try {
        const response = await fetch(`${API_URL}/health`);
        const result = await response.json() as BackendHealth;
        if (active) setHealth(result);
      } catch {
        if (active) setHealth(null);
      }
    };
    void checkHealth();
    const timer = setInterval(() => void checkHealth(), 30_000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  useEffect(() => { if (guildId) void loadGuildData(guildId); }, [guildId, loadGuildData]);

  const setModule = (key: keyof Configuration["modules"], value: boolean) => {
    setConfig((current) => current ? { ...current, modules: { ...current.modules, [key]: value } } : current);
  };
  const setSectionValue = <K extends "moderation" | "automod" | "tickets" | "welcome" | "autoRole" | "minecraft" | "security" | "recruitment" | "broadcasts" | "teamOps">(
    sectionKey: K, key: keyof Configuration[K], value: Configuration[K][keyof Configuration[K]]
  ) => {
    setConfig((current) => current ? {
      ...current,
      [sectionKey]: { ...current[sectionKey], [key]: value }
    } : current);
  };

  async function saveConfig() {
    if (!config || !guildId) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await apiFetch(`/api/guilds/${guildId}/config`, {
        method: "PUT",
        body: JSON.stringify({
          modules: config.modules,
          moderation: config.moderation,
          automod: config.automod,
          tickets: config.tickets,
          welcome: config.welcome,
          autoRole: config.autoRole,
          minecraft: config.minecraft,
          security: config.security,
          recruitment: config.recruitment,
          broadcasts: config.broadcasts,
          teamOps: config.teamOps
        })
      });
      setNotice("Changes saved. The bot will use them right away.");
    } catch (saveError) { setError(getErrorMessage(saveError)); }
    finally { setBusy(false); }
  }

  async function publishPanel() {
    setBusy(true); setError(""); setNotice("");
    try {
      await apiFetch(`/api/guilds/${guildId}/tickets/publish`, { method: "POST", body: "{}" });
      setNotice("Ticket panel published to Discord.");
    } catch (publishError) { setError(getErrorMessage(publishError)); }
    finally { setBusy(false); }
  }

  async function reviewRequest(requestId: string, status: "approved" | "denied") {
    setBusy(true); setError("");
    try {
      await apiFetch(`/api/guilds/${guildId}/whitelist/${requestId}/review`, { method: "POST", body: JSON.stringify({ status }) });
      setRequests((current) => current.map((request) => request._id === requestId ? { ...request, status } : request));
      setNotice(`Whitelist request ${status}.`);
    } catch (reviewError) { setError(getErrorMessage(reviewError)); }
    finally { setBusy(false); }
  }

  async function createBroadcast() {
    if (!guildId || !campaignRoleId || !campaignContent.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await apiFetch(`/api/guilds/${guildId}/broadcasts`, {
        method: "POST",
        body: JSON.stringify({
          roleId: campaignRoleId,
          content: campaignContent.trim(),
          ...(campaignSchedule ? { scheduledAt: new Date(campaignSchedule).toISOString() } : {})
        })
      });
      setCampaignContent("");
      setCampaignSchedule("");
      setClanOps(await apiFetch<ClanOpsData>(`/api/guilds/${guildId}/clan-ops`));
      setNotice(campaignSchedule ? "DM campaign scheduled." : "DM campaign queued for delivery.");
    } catch (campaignError) { setError(getErrorMessage(campaignError)); }
    finally { setBusy(false); }
  }

  async function cancelBroadcast(campaignId: string) {
    setBusy(true); setError("");
    try {
      await apiFetch(`/api/guilds/${guildId}/broadcasts/${campaignId}/cancel`, { method: "POST", body: "{}" });
      setClanOps(await apiFetch<ClanOpsData>(`/api/guilds/${guildId}/clan-ops`));
      setNotice("Scheduled campaign cancelled.");
    } catch (campaignError) { setError(getErrorMessage(campaignError)); }
    finally { setBusy(false); }
  }

  async function logout() {
    try { await apiFetch("/api/auth/logout", { method: "POST", body: "{}" }); }
    finally { window.location.href = "/"; }
  }

  if (loading && !user) return <div className="grid min-h-screen place-items-center bg-ink text-sm text-muted">Connecting to your server…</div>;
  if (!user) return <main className="grid min-h-screen place-items-center bg-ink p-6"><div className="max-w-md rounded-2xl border border-line bg-panel p-8 text-center">
    <CircleHelp className="mx-auto text-mint" size={30} /><h1 className="mt-5 text-xl font-semibold">Sign in to continue</h1><p className="mt-2 text-sm leading-6 text-muted">{error || "Your Discord session is missing or expired."}</p>
    <a className="mt-6 inline-block rounded-xl bg-mint px-5 py-3 text-sm font-semibold text-ink" href={`${API_URL}/auth/discord`}>Continue with Discord</a>
  </div></main>;

  const initials = user.globalName || user.username;
  return <div className="min-h-screen bg-ink">
    <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col border-r border-line bg-[#0e161f] lg:flex">
      <a href="/" className="flex h-[76px] items-center gap-3 border-b border-line px-6"><span className="grid h-9 w-9 place-items-center rounded-xl bg-mint text-ink"><Server size={19} /></span><span className="text-sm font-bold tracking-widest">LUNARECLIPS</span></a>
      <div className="px-4 pt-6"><p className="mb-3 px-2 text-[10px] font-semibold uppercase tracking-[.2em] text-slate-500">Workspace</p>
        <div className="relative"><select value={guildId} onChange={(event) => setGuildId(event.target.value)} aria-label="Select Discord server" className="w-full appearance-none rounded-xl border border-line bg-panel px-3 py-3 pr-8 text-sm outline-none">
          {guilds.map((guild) => <option key={guild.id} value={guild.id}>{guild.name}</option>)}
        </select><ChevronDown size={15} className="pointer-events-none absolute right-3 top-3.5 text-muted" /></div>
      </div>
      <nav className="mt-8 space-y-1 px-3">
        {navItems.map(({ id, label, icon: Icon }) => <button key={id} onClick={() => setSection(id)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${section === id ? "bg-mint/10 text-mint" : "text-muted hover:bg-white/5 hover:text-white"}`}><Icon size={17} />{label}</button>)}
      </nav>
      <div className="mt-auto border-t border-line p-4"><div className="flex items-center gap-3 rounded-xl bg-panel p-3">
        {user.avatar ? <img className="h-9 w-9 rounded-full" src={`https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`} alt="" /> : <span className="grid h-9 w-9 place-items-center rounded-full bg-slate-700 text-sm">{initials[0]}</span>}
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{initials}</p><p className="truncate text-xs text-muted">Discord admin</p></div><button onClick={() => void logout()} title="Sign out" className="text-muted hover:text-white"><LogOut size={16} /></button>
      </div></div>
    </aside>

    <main className="min-h-screen lg:pl-64">
      <header className="sticky top-0 z-10 flex min-h-[76px] items-center justify-between border-b border-line bg-ink/90 px-5 backdrop-blur-xl sm:px-8">
        <div><p className="text-xs text-muted">SERVER CONTROL ROOM</p><h1 className="mt-1 text-lg font-semibold">{currentGuild?.name || "Your server"}</h1></div>
        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-2 rounded-full border border-line px-3 py-2 text-xs text-muted sm:flex"><span className={`h-1.5 w-1.5 rounded-full ${health?.discord === "connected" ? "bg-mint" : "bg-amber-400"}`} />{health?.discord === "connected" ? "Bot connected" : "Bot unavailable"}</div>
          <button onClick={() => void saveConfig()} disabled={busy || !config} className="inline-flex items-center gap-2 rounded-xl bg-mint px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-[#7cf0c4] disabled:opacity-50"><Save size={16} />{busy ? "Working…" : "Save changes"}</button>
        </div>
      </header>
      <nav className="flex gap-2 overflow-x-auto border-b border-line px-4 py-2 lg:hidden">
        {navItems.map(({ id, label, icon: Icon }) => <button key={id} onClick={() => setSection(id)} className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs ${section === id ? "bg-mint/10 text-mint" : "text-muted"}`}><Icon size={15} />{label}</button>)}
      </nav>

      <div className="mx-auto max-w-6xl space-y-6 p-5 sm:p-8">
        {error && <div role="alert" className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"><X size={17} className="mt-0.5 shrink-0" />{error}</div>}
        {notice && <div role="status" className="flex items-center gap-3 rounded-xl border border-mint/20 bg-mint/5 px-4 py-3 text-sm text-mint"><Check size={17} />{notice}</div>}
        {loading && <div className="rounded-xl border border-line bg-panel p-5 text-sm text-muted">Loading server configuration…</div>}
        {!loading && config && <>
          {section === "overview" && <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm text-mint">GOOD TO SEE YOU</p><h2 className="mt-2 text-3xl font-semibold tracking-tight">Your world, at a glance.</h2><p className="mt-2 text-sm text-muted">Keep the community welcoming and the server running smoothly.</p></div><button onClick={() => setSection("moderation")} className="rounded-xl border border-line px-4 py-2.5 text-sm hover:bg-white/5">Configure modules</button></div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {[
                { label: "Moderation", enabled: config.modules.moderation, icon: Shield, text: "Commands & logs" },
                { label: "AutoMod", enabled: config.modules.automod && config.automod.enabled, icon: ShieldAlert, text: "Spam & link protection" },
                { label: "Tickets", enabled: config.modules.tickets, icon: Ticket, text: "Player support" },
                { label: "Welcome", enabled: config.modules.welcome, icon: MessageSquareText, text: "Personalized join messages" },
                { label: "Auto-role", enabled: config.modules.autoRole, icon: Users, text: "Roles on member join" },
                { label: "Minecraft status", enabled: config.modules.minecraftStatus, icon: Gamepad2, text: "Live status embed" },
                { label: "Security shields", enabled: config.security.enabled, icon: ShieldAlert, text: "Antinuke logging & recovery" },
                { label: "Recruitment", enabled: config.modules.recruitment, icon: Users, text: "Recruit records & tiers" },
                { label: "DM broadcasts", enabled: config.modules.broadcasts && config.broadcasts.enabled, icon: Megaphone, text: "Templates & scheduled role campaigns" },
                { label: "Team operations", enabled: config.modules.teamOps && config.teamOps.enabled, icon: Swords, text: "Warps, attendance & rank tools" }
              ].map(({ label, enabled, icon: Icon, text }) => <button key={label} onClick={() => setSection(label === "AutoMod" ? "automod" : label === "Tickets" ? "tickets" : label === "Welcome" ? "welcome" : label === "Auto-role" ? "autoRole" : label === "Minecraft status" ? "minecraft" : ["Security shields", "Recruitment", "DM broadcasts", "Team operations"].includes(label) ? "clanOps" : "moderation")} className="rounded-2xl border border-line bg-panel p-5 text-left transition hover:border-mint/30">
                <div className="flex items-center justify-between"><span className="grid h-10 w-10 place-items-center rounded-xl bg-white/5 text-mint"><Icon size={19} /></span><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${enabled ? "bg-mint/10 text-mint" : "bg-slate-700/50 text-muted"}`}>{enabled ? "ENABLED" : "PAUSED"}</span></div>
                <h3 className="mt-5 font-semibold">{label}</h3><p className="mt-1 text-xs text-muted">{text}</p>
              </button>)}
            </div>
            <div className="grid gap-5 lg:grid-cols-2">
              <Panel title="Minecraft server" description={config.minecraft.host ? `${config.minecraft.host}:${config.minecraft.port}` : "Add your server address in Minecraft settings."}>
                <div className="flex items-center gap-3 rounded-xl bg-ink p-4"><span className={`h-2.5 w-2.5 rounded-full ${config.modules.minecraftStatus && config.minecraft.host ? "bg-mint" : "bg-slate-600"}`} /><div><p className="text-sm font-medium">{config.modules.minecraftStatus && config.minecraft.host ? "Monitoring configured" : "Not connected yet"}</p><p className="mt-1 text-xs text-muted">Status refreshes every {config.minecraft.refreshIntervalSeconds} seconds.</p></div><button onClick={() => setSection("minecraft")} className="ml-auto text-sm text-mint">Manage</button></div>
              </Panel>
              <Panel title="Whitelist inbox" description="Review player applications from Discord.">
                <div className="flex items-center justify-between"><span className="text-sm text-muted">Pending applications</span><strong className="text-2xl">{requests.filter((request) => request.status === "pending").length}</strong></div>
                <button onClick={() => setSection("minecraft")} className="mt-4 text-sm text-mint">Review requests <ArrowLeft className="ml-1 inline rotate-180" size={14} /></button>
              </Panel>
            </div>
          </div>}

          {section === "moderation" && <div className="space-y-6">
            <PageHeading eyebrow="COMMUNITY SAFETY" title="Moderation" description="Configure moderation availability and choose where the audit trail lives." />
            <Panel title="Moderation module" description="Prefix commands for timeouts, bans, kicks, warnings, and message cleanup.">
              <ToggleRow title="Enable moderation commands" detail="When off, moderation commands are unavailable." checked={config.modules.moderation} onChange={(value) => setModule("moderation", value)} />
            </Panel>
            <Panel title="Audit log channels" description="Bot actions and message edits/deletions are recorded in these channels.">
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Moderation log channel"><Select label="Moderation log channel" value={config.moderation.modLogChannelId} options={channelOptions} onChange={(value) => setSectionValue("moderation", "modLogChannelId", value)} /></Field>
                <Field label="Message log channel"><Select label="Message log channel" value={config.moderation.messageLogChannelId} options={channelOptions} onChange={(value) => setSectionValue("moderation", "messageLogChannelId", value)} /></Field>
              </div>
            </Panel>
            <Panel title="Permission guide" description="Commands require the matching Discord permission, and the bot needs the corresponding permission above the target member in the role list.">
              <div className="grid gap-3 text-sm text-muted sm:grid-cols-2"><p><b className="text-slate-200">Manage Messages</b> — !purge</p><p><b className="text-slate-200">Moderate Members</b> — !mute, !warn</p><p><b className="text-slate-200">Kick Members</b> — !kick</p><p><b className="text-slate-200">Ban Members</b> — !ban, !unban, !softban</p></div>
            </Panel>
          </div>}

          {section === "automod" && <div className="space-y-6">
            <PageHeading eyebrow="REAL-TIME PROTECTION" title="AutoMod" description="Catch flood spam, unauthorized links, and custom phrases before they disrupt chat." />
            <Panel title="Protection controls"><div className="space-y-3">
              <ToggleRow title="Enable AutoMod" detail="Master switch for automated message checks." checked={config.modules.automod && config.automod.enabled} onChange={(value) => { setModule("automod", value); setSectionValue("automod", "enabled", value); }} />
              <ToggleRow title="Block unauthorized links" detail="Links are allowed only for the domains listed below." checked={config.automod.blockLinks} onChange={(value) => setSectionValue("automod", "blockLinks", value)} />
            </div></Panel>
            <Panel title="Flood limit" description="Messages over the limit in the time window are deleted and recorded.">
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Maximum messages"><TextInput type="number" min={2} max={10} value={config.automod.maxMessages} onChange={(event) => setSectionValue("automod", "maxMessages", Number(event.target.value))} /></Field>
                <Field label="Time window (seconds)"><TextInput type="number" min={2} max={30} value={config.automod.intervalSeconds} onChange={(event) => setSectionValue("automod", "intervalSeconds", Number(event.target.value))} /></Field>
              </div>
            </Panel>
            <Panel title="Blocked patterns" description="One regular expression per line. Invalid expressions are ignored and logged.">
              <Field label="Regex patterns"><TextArea rows={5} placeholder={"badword\\b\nanother phrase"} value={config.automod.blockedPatterns.join("\n")} onChange={(event) => setSectionValue("automod", "blockedPatterns", event.target.value.split("\n").filter(Boolean))} /></Field>
              <div className="mt-5 max-w-sm"><Field label="Sensitivity" hint={`${config.automod.sensitivity}/5`}><input aria-label="AutoMod sensitivity" type="range" min={1} max={5} value={config.automod.sensitivity} onChange={(event) => setSectionValue("automod", "sensitivity", Number(event.target.value))} className="w-full accent-mint" /><p className="mt-1 text-xs text-muted">Higher sensitivity normalizes punctuation and whitespace before matching.</p></Field></div>
            </Panel>
            <Panel title="Allowed link domains" description="Hostnames only, one per line (for example: example.com). Subdomains are also allowed.">
              <Field label="Domains"><TextArea rows={3} placeholder="example.com" value={config.automod.allowedDomains.join("\n")} onChange={(event) => setSectionValue("automod", "allowedDomains", event.target.value.split("\n").map((domain) => domain.trim()).filter(Boolean))} /></Field>
            </Panel>
          </div>}

          {section === "tickets" && <div className="space-y-6">
            <PageHeading eyebrow="PLAYER SUPPORT" title="Ticket panel" description="Design your panel, preview it live, then publish it to Discord." />
            <Panel title="Ticket system"><ToggleRow title="Enable tickets" detail="Allow players to create private support channels." checked={config.modules.tickets} onChange={(value) => setModule("tickets", value)} /></Panel>
            <div className="grid gap-6 xl:grid-cols-[1fr_.85fr]">
              <div className="space-y-6">
                <Panel title="Panel appearance" description="The preview updates as you make changes.">
                  <div className="space-y-5">
                    <Field label="Panel title"><TextInput maxLength={256} value={config.tickets.title} onChange={(event) => setSectionValue("tickets", "title", event.target.value)} /></Field>
                    <Field label="Description"><TextArea rows={4} maxLength={4000} value={config.tickets.description} onChange={(event) => setSectionValue("tickets", "description", event.target.value)} /></Field>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Accent color"><div className="flex gap-2"><TextInput value={config.tickets.color} onChange={(event) => setSectionValue("tickets", "color", event.target.value)} /><input aria-label="Ticket panel color picker" type="color" value={/^#[0-9a-f]{6}$/i.test(config.tickets.color) ? config.tickets.color : "#5865F2"} onChange={(event) => setSectionValue("tickets", "color", event.target.value)} className="h-11 w-12 cursor-pointer rounded-lg border border-line bg-ink p-1" /></div></Field>
                      <Field label="Banner image URL"><TextInput type="url" placeholder="https://" value={config.tickets.imageUrl} onChange={(event) => setSectionValue("tickets", "imageUrl", event.target.value)} /></Field>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Button label"><TextInput maxLength={80} value={config.tickets.buttonLabel} onChange={(event) => setSectionValue("tickets", "buttonLabel", event.target.value)} /></Field>
                      <Field label="Button style"><Select label="Button style" value={config.tickets.buttonStyle} options={[{ value: "Primary", label: "Blurple" }, { value: "Secondary", label: "Grey" }, { value: "Success", label: "Green" }]} onChange={(value) => setSectionValue("tickets", "buttonStyle", value as Configuration["tickets"]["buttonStyle"])} /></Field>
                    </div>
                  </div>
                </Panel>
                <Panel title="Categories" description="Players choose one of these categories when creating a ticket (up to 5).">
                  <div className="space-y-4">
                    {config.tickets.categories.map((category, index) => <div key={category.id} className="rounded-xl border border-line bg-ink/60 p-4">
                      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                        <Field label={`Category ${index + 1}`}><TextInput value={category.label} onChange={(event) => {
                          const categories = [...config.tickets.categories]; categories[index] = { ...category, label: event.target.value }; setSectionValue("tickets", "categories", categories);
                        }} /></Field>
                        <Field label="Description"><TextInput value={category.description || ""} onChange={(event) => {
                          const categories = [...config.tickets.categories]; categories[index] = { ...category, description: event.target.value }; setSectionValue("tickets", "categories", categories);
                        }} /></Field>
                        <button aria-label="Remove category" disabled={config.tickets.categories.length <= 1} onClick={() => setSectionValue("tickets", "categories", config.tickets.categories.filter((_, itemIndex) => itemIndex !== index))} className="mt-7 rounded-lg border border-line p-2 text-muted hover:text-red-300 disabled:opacity-30"><X size={16} /></button>
                      </div>
                    </div>)}
                    <button disabled={config.tickets.categories.length >= 5} onClick={() => setSectionValue("tickets", "categories", [...config.tickets.categories, { id: `category-${Date.now()}`, label: "New category", description: "How can the team help?" }])} className="rounded-lg border border-line px-3 py-2 text-sm text-mint hover:bg-white/5 disabled:opacity-40">+ Add category</button>
                  </div>
                </Panel>
                <Panel title="Ticket channels & access" description="The bot needs Manage Channels and View Channel permissions.">
                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field label="Panel channel"><Select label="Ticket panel channel" value={config.tickets.setupChannelId} options={channelOptions} onChange={(value) => setSectionValue("tickets", "setupChannelId", value)} /></Field>
                    <Field label="Ticket category (optional)"><Select label="Ticket category channel" value={config.tickets.categoryChannelId} options={categoryChannelOptions} onChange={(value) => setSectionValue("tickets", "categoryChannelId", value)} /></Field>
                    <Field label="Staff role"><Select label="Ticket staff role" value={config.tickets.staffRoleId} options={roleOptions} onChange={(value) => setSectionValue("tickets", "staffRoleId", value)} /></Field>
                    <Field label="Ticket log channel"><Select label="Ticket log channel" value={config.tickets.logChannelId} options={channelOptions} onChange={(value) => setSectionValue("tickets", "logChannelId", value)} /></Field>
                  </div>
                  <button disabled={busy || !config.tickets.setupChannelId} onClick={() => void publishPanel()} className="mt-5 rounded-xl bg-mint px-4 py-3 text-sm font-semibold text-ink hover:bg-[#7cf0c4] disabled:opacity-40">Publish panel to Discord</button>
                </Panel>
              </div>
              <div className="xl:sticky xl:top-24 xl:self-start">
                <p className="mb-3 text-xs font-semibold uppercase tracking-[.18em] text-muted">Live Discord preview</p>
                <div className="rounded-2xl border border-[#29323c] bg-[#313338] p-5 shadow-xl">
                  <div className="flex gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-indigo-500 text-white"><Ticket size={19} /></div>
                    <div className="min-w-0 flex-1"><div className="flex items-baseline gap-2"><span className="text-sm font-semibold text-white">LunarEclips</span><span className="rounded bg-[#5865f2] px-1 text-[9px] font-semibold text-white">BOT</span><span className="text-[10px] text-slate-400">Today at 12:00 PM</span></div>
                      <div className="mt-2 overflow-hidden rounded border-l-4 bg-[#2b2d31] p-4" style={{ borderColor: config.tickets.color }}>
                        <p className="font-semibold text-white">{config.tickets.title || "Panel title"}</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-300">{config.tickets.description || "Panel description"}</p>
                        {config.tickets.imageUrl && <img src={config.tickets.imageUrl} alt="Ticket panel banner preview" className="mt-3 max-h-44 w-full rounded object-cover" />}
                        <div className="mt-4 flex flex-wrap gap-2"><button className={`rounded px-4 py-2 text-xs font-semibold text-white ${config.tickets.buttonStyle === "Success" ? "bg-[#248046]" : config.tickets.buttonStyle === "Secondary" ? "bg-[#4e5058]" : "bg-[#5865f2]"}`}>{config.tickets.buttonLabel || "Open a ticket"}</button></div>
                      </div>
                      <p className="mt-3 text-[11px] text-slate-400">After clicking, players choose a category:</p>
                      <div className="mt-2 rounded border border-[#4e5058] px-3 py-2 text-xs text-slate-300">{config.tickets.categories.map((category) => category.label).join("　·　")}</div>
                    </div>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-5 text-muted">The Discord embed layout is shown above. Panel changes must be saved before publishing.</p>
              </div>
            </div>
          </div>}

          {section === "welcome" && <div className="space-y-6">
            <PageHeading eyebrow="FIRST IMPRESSIONS" title="Welcome messages" description="Send a custom embed when a new member joins your Discord server." />
            <Panel title="Welcome module">
              <ToggleRow title="Enable welcome messages" detail="Send the configured embed for each new member." checked={config.modules.welcome} onChange={(value) => setModule("welcome", value)} />
            </Panel>
            <Panel title="Welcome embed" description="Use {user}, {server}, and {memberCount} in the title or description.">
              <div className="grid gap-5 lg:grid-cols-2">
                <div className="space-y-5">
                  <Field label="Welcome channel"><Select label="Welcome channel" value={config.welcome.channelId} options={channelOptions} onChange={(value) => setSectionValue("welcome", "channelId", value)} /></Field>
                  <Field label="Embed title"><TextInput maxLength={256} placeholder="Welcome to {server}!" value={config.welcome.title} onChange={(event) => setSectionValue("welcome", "title", event.target.value)} /></Field>
                  <Field label="Description"><TextArea rows={5} maxLength={4000} placeholder="Welcome {user}! You're member #{memberCount}." value={config.welcome.description} onChange={(event) => setSectionValue("welcome", "description", event.target.value)} /></Field>
                  <Field label="Banner image URL (HTTPS)"><TextInput type="url" placeholder="https://example.com/welcome.png" value={config.welcome.imageUrl} onChange={(event) => setSectionValue("welcome", "imageUrl", event.target.value)} /></Field>
                </div>
                <div>
                  <p className="mb-3 text-xs font-semibold uppercase tracking-[.18em] text-muted">Example preview</p>
                  <div className="rounded-2xl border border-[#29323c] bg-[#313338] p-5">
                    <div className="flex gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-mint/20 text-mint"><Users size={19} /></div>
                      <div className="min-w-0 flex-1"><div className="text-sm font-semibold text-white">LunarEclips <span className="ml-1 rounded bg-[#5865f2] px-1 text-[9px]">BOT</span></div>
                        <div className="mt-2 overflow-hidden rounded border-l-4 border-mint bg-[#2b2d31] p-4">
                          <p className="font-semibold text-white">{config.welcome.title.replaceAll("{user}", "@Retry").replaceAll("{server}", currentGuild?.name || "Your server").replaceAll("{memberCount}", "128")}</p>
                          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-300">{config.welcome.description.replaceAll("{user}", "@Retry").replaceAll("{server}", currentGuild?.name || "Your server").replaceAll("{memberCount}", "128")}</p>
                          {config.welcome.imageUrl && <img src={config.welcome.imageUrl} alt="Welcome banner preview" className="mt-3 max-h-44 w-full rounded object-cover" />}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </Panel>
          </div>}

          {section === "autoRole" && <div className="space-y-6">
            <PageHeading eyebrow="JOIN AUTOMATION" title="Auto-role" description="Assign selected roles automatically when a new member joins." />
            <Panel title="Auto-role module">
              <ToggleRow title="Enable automatic roles" detail="The bot assigns every selected role on member join." checked={config.modules.autoRole} onChange={(value) => setModule("autoRole", value)} />
            </Panel>
            <Panel title="Roles to assign" description="Select one or more roles. The bot needs Manage Roles, and its highest role must be above each selected role.">
              {roleOptions.length ? <div className="grid gap-2 sm:grid-cols-2">
                {roles.map((role) => <label key={role.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-ink/60 px-4 py-3 text-sm hover:border-mint/30">
                  <input type="checkbox" checked={config.autoRole.roleIds.includes(role.id)} onChange={(event) => {
                    const roleIds = event.target.checked
                      ? [...new Set([...config.autoRole.roleIds, role.id])]
                      : config.autoRole.roleIds.filter((roleId) => roleId !== role.id);
                    setSectionValue("autoRole", "roleIds", roleIds);
                  }} className="h-4 w-4 accent-mint" />
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: role.color || "#64748b" }} />
                  {role.name}
                </label>)}
              </div> : <EmptyState text="No assignable roles are available. Check the bot role position and permissions." />}
            </Panel>
          </div>}

          {section === "minecraft" && <div className="space-y-6">
            <PageHeading eyebrow="YOUR SURVIVAL WORLD" title="Minecraft" description="Configure a live status embed and manage player whitelist applications." />
            <Panel title="Server status embed" description="The bot pings the server and edits its status embed on the configured refresh interval.">
              <div className="mb-5">
                <ToggleRow title="Enable Minecraft status embed" detail="Publish online/offline state, player count, version, and latency." checked={config.modules.minecraftStatus} onChange={(value) => setModule("minecraftStatus", value)} />
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Minecraft host to ping"><TextInput placeholder="play.example.com" value={config.minecraft.host} onChange={(event) => setSectionValue("minecraft", "host", event.target.value)} /></Field>
                <Field label="Display IP / domain"><TextInput placeholder={config.minecraft.host || "play.example.com"} value={config.minecraft.displayHost} onChange={(event) => setSectionValue("minecraft", "displayHost", event.target.value)} /><span className="block text-xs text-muted">Overrides only the address shown in the embed; it does not change the ping target or RCON settings.</span></Field>
                <Field label="Server port"><TextInput type="number" min={1} max={65535} value={config.minecraft.port} onChange={(event) => setSectionValue("minecraft", "port", Number(event.target.value))} /></Field>
                <Field label="Status channel"><Select label="Minecraft status channel" value={config.minecraft.statusChannelId} options={channelOptions} onChange={(value) => setSectionValue("minecraft", "statusChannelId", value)} /></Field>
                <Field label="Refresh interval (seconds)" hint="15–3600"><TextInput type="number" min={15} max={3600} value={config.minecraft.refreshIntervalSeconds} onChange={(event) => setSectionValue("minecraft", "refreshIntervalSeconds", Number(event.target.value))} /></Field>
                <div className="flex items-end"><ToggleRow title="Whitelist applications" detail="Allow requests using !whitelist <username>." checked={config.minecraft.whitelistEnabled} onChange={(value) => setSectionValue("minecraft", "whitelistEnabled", value)} /></div>
              </div>
              <div className="mt-5 rounded-xl border border-amber-400/20 bg-amber-400/5 p-4 text-xs leading-5 text-amber-100/80">Whitelist approvals send commands over RCON. Configure RCON_HOST, RCON_PORT, and RCON_PASSWORD on the backend, then restrict RCON access to the bot host.</div>
            </Panel>
            <Panel title="Whitelist applications" description="Approve a request to add the player to the server whitelist. RCON must be configured.">
              {requests.length ? <div className="overflow-x-auto"><table className="w-full min-w-[540px] text-left text-sm"><thead className="text-xs text-muted"><tr><th className="pb-3 font-medium">Minecraft name</th><th className="pb-3 font-medium">Discord user</th><th className="pb-3 font-medium">Status</th><th className="pb-3 font-medium">Action</th></tr></thead><tbody>
                {requests.map((request) => <tr key={request._id} className="border-t border-line"><td className="py-3 font-medium">{request.minecraftUsername}</td><td className="py-3 text-muted">{request.discordUserId}</td><td className="py-3 capitalize text-muted">{request.status}</td><td className="py-3">{request.status === "pending" && <div className="flex gap-2"><button disabled={busy} onClick={() => void reviewRequest(request._id, "approved")} className="rounded-lg bg-mint/10 px-3 py-1.5 text-xs text-mint disabled:opacity-50">Approve</button><button disabled={busy} onClick={() => void reviewRequest(request._id, "denied")} className="rounded-lg bg-red-400/10 px-3 py-1.5 text-xs text-red-300 disabled:opacity-50">Deny</button></div>}</td></tr>)}
              </tbody></table></div> : <EmptyState text="No whitelist requests yet. Players can apply with !whitelist in Discord." />}
            </Panel>
          </div>}

          {section === "clanOps" && <div className="space-y-6">
            <PageHeading eyebrow="CLAN CONTROL" title="Clan operations" description="Configure security, recruitment, broadcasts, and team workflows. Use !help in Discord for command syntax." />
            <Panel title="Antinuke & trusted operators" description="Recovery is opt-in. The bot needs View Audit Log, Manage Roles, Manage Channels, and permission to restore the affected objects.">
              <div className="space-y-4">
                <ToggleRow title="Enable security shields" detail="Master switch for deletion recovery, mass-mention filtering, and audit alerts." checked={config.security.enabled} onChange={(value) => {
                  setSectionValue("security", "enabled", value); setModule("security", value);
                }} />
                <Field label="Security audit channel"><Select label="Security audit channel" value={config.security.logChannelId} options={channelOptions} onChange={(value) => setSectionValue("security", "logChannelId", value)} /></Field>
                <div className="grid gap-2 sm:grid-cols-2">
                  {["bot", "ban", "kick", "channel", "role", "webhook", "guild", "ping"].map((shield) => <label key={shield} className="flex items-center gap-3 rounded-xl border border-line bg-ink/60 px-4 py-3 text-sm capitalize">
                    <input type="checkbox" checked={config.security.shields.includes(shield)} onChange={(event) => {
                      const shields = event.target.checked
                        ? [...new Set([...config.security.shields, shield])]
                        : config.security.shields.filter((entry) => entry !== shield);
                      setSectionValue("security", "shields", shields);
                    }} className="h-4 w-4 accent-mint" />{shield} shield
                  </label>)}
                </div>
                <Field label="Trusted user IDs" hint="one Discord ID per line; the server owner is trusted automatically">
                  <TextArea rows={3} value={config.security.whitelistUserIds.join("\n")} onChange={(event) => setSectionValue("security", "whitelistUserIds", event.target.value.split("\n").map((id) => id.trim()).filter(Boolean))} />
                </Field>
                <p className="text-xs leading-5 text-amber-200/80">Selected ban/kick/webhook/guild shields only alert on unauthorized audit events. The bot deliberately does not auto-ban people or strip permissions. Channel/role deletes are restored only when Discord identifies an untrusted actor.</p>
              </div>
            </Panel>

            <Panel title="Recruitment management" description="Recruit role, access roles, templates, milestone tiers, and log routing.">
              <div className="space-y-5">
                <ToggleRow title="Enable recruitment" detail="Allow recruitment commands and tracking." checked={config.modules.recruitment} onChange={(value) => setModule("recruitment", value)} />
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="Role assigned to recruits"><Select label="Recruit role" value={config.recruitment.teamRoleId} options={roleOptions} onChange={(value) => setSectionValue("recruitment", "teamRoleId", value)} /></Field>
                  <Field label="Recruitment log channel"><Select label="Recruitment log channel" value={config.recruitment.logChannelId} options={channelOptions} onChange={(value) => setSectionValue("recruitment", "logChannelId", value)} /></Field>
                </div>
                <div className="grid gap-5 lg:grid-cols-2">
                  <Field label="Recruiter roles" hint="members with these roles may recruit">
                    <div className="max-h-48 space-y-2 overflow-auto rounded-xl border border-line p-3">{roles.map((role) => <label key={role.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={config.recruitment.recruiterRoleIds.includes(role.id)} onChange={(event) => setSectionValue("recruitment", "recruiterRoleIds", event.target.checked ? [...new Set([...config.recruitment.recruiterRoleIds, role.id])] : config.recruitment.recruiterRoleIds.filter((id) => id !== role.id))} className="accent-mint" />{role.name}</label>)}</div>
                  </Field>
                  <Field label="Recruitment manager roles">
                    <div className="max-h-48 space-y-2 overflow-auto rounded-xl border border-line p-3">{roles.map((role) => <label key={role.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={config.recruitment.permissionRoleIds.includes(role.id)} onChange={(event) => setSectionValue("recruitment", "permissionRoleIds", event.target.checked ? [...new Set([...config.recruitment.permissionRoleIds, role.id])] : config.recruitment.permissionRoleIds.filter((id) => id !== role.id))} className="accent-mint" />{role.name}</label>)}</div>
                  </Field>
                </div>
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="Recruit welcome template" hint="supports {user}, {recruiter}, {server}">
                    <TextArea rows={3} maxLength={1000} value={config.recruitment.welcomeTemplate} onChange={(event) => setSectionValue("recruitment", "welcomeTemplate", event.target.value)} />
                  </Field>
                  <Field label="Recruiter whitelist" hint="one user ID per line">
                    <TextArea rows={3} value={config.recruitment.whitelistUserIds.join("\n")} onChange={(event) => setSectionValue("recruitment", "whitelistUserIds", event.target.value.split("\n").map((id) => id.trim()).filter(Boolean))} />
                  </Field>
                </div>
                <Field label="Recruit tiers" hint="one roleId=count per line">
                  <TextArea rows={3} placeholder="12345678901234567=5" value={config.recruitment.tierRoles.map((tier) => `${tier.roleId}=${tier.count}`).join("\n")} onChange={(event) => setSectionValue("recruitment", "tierRoles", event.target.value.split("\n").map((line) => {
                    const [roleId, count] = line.split("=");
                    return { roleId: roleId?.trim() ?? "", count: Number(count) };
                  }).filter((tier) => tier.roleId && Number.isInteger(tier.count) && tier.count > 0))} />
                </Field>
                <div className="rounded-xl border border-line bg-ink/60 p-4">
                  <p className="mb-2 text-sm font-medium">Top recruiters</p>
                  {clanOps.recruitment.length ? clanOps.recruitment.map((entry, index) => <p key={entry._id} className="py-1 text-sm text-muted">{index + 1}. <span className="text-slate-200">{entry._id}</span> — {entry.count}</p>) : <p className="text-xs text-muted">No recruit records yet.</p>}
                </div>
              </div>
            </Panel>

            <Panel title="DM broadcasts & templates" description="Campaigns require Manage Server; each server is limited to 3 campaigns/day and 100 recipients/campaign.">
              <div className="space-y-5">
                <ToggleRow title="Enable broadcasts" detail="Master switch for sending and scheduling role-targeted DMs." checked={config.broadcasts.enabled} onChange={(value) => { setSectionValue("broadcasts", "enabled", value); setModule("broadcasts", value); }} />
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="Campaign audit channel"><Select label="Campaign audit channel" value={config.broadcasts.logChannelId} options={channelOptions} onChange={(value) => setSectionValue("broadcasts", "logChannelId", value)} /></Field>
                  <Field label="Scheduling timezone"><Select label="Broadcast timezone" value={config.broadcasts.timezone} options={[{ value: "Asia/Kolkata", label: "Asia/Kolkata (IST)" }, { value: "UTC", label: "UTC" }, { value: "America/New_York", label: "America/New_York" }, { value: "Europe/London", label: "Europe/London" }]} onChange={(value) => setSectionValue("broadcasts", "timezone", value)} /></Field>
                </div>
                <div className="space-y-3">
                  <p className="text-sm font-medium">Saved templates</p>
                  {config.broadcasts.templates.map((template, index) => <div key={`${template.name}-${index}`} className="grid gap-3 rounded-xl border border-line bg-ink/60 p-3 sm:grid-cols-[1fr_2fr_auto]">
                    <TextInput aria-label="DM template name" value={template.name} onChange={(event) => {
                      const templates = [...config.broadcasts.templates]; templates[index] = { ...template, name: event.target.value.toLowerCase() }; setSectionValue("broadcasts", "templates", templates);
                    }} />
                    <TextInput aria-label="DM template message" value={template.content} onChange={(event) => {
                      const templates = [...config.broadcasts.templates]; templates[index] = { ...template, content: event.target.value }; setSectionValue("broadcasts", "templates", templates);
                    }} />
                    <button aria-label="Delete DM template" onClick={() => setSectionValue("broadcasts", "templates", config.broadcasts.templates.filter((_, itemIndex) => itemIndex !== index))} className="rounded-lg border border-line px-3 text-red-300">Remove</button>
                  </div>)}
                  <button disabled={config.broadcasts.templates.length >= 20} onClick={() => setSectionValue("broadcasts", "templates", [...config.broadcasts.templates, { name: `template-${config.broadcasts.templates.length + 1}`, content: "Hello {user.display_name}!" }])} className="rounded-lg border border-line px-3 py-2 text-sm text-mint disabled:opacity-40">+ Add template</button>
                  <p className="text-xs text-muted">Tokens: {"{user.name}"}, {"{user.display_name}"}, {"{user.mention}"}, {"{user.id}"}, {"{server.name}"}, {"{member_count}"}.</p>
                </div>
                <div className="grid gap-4 rounded-xl border border-line bg-ink/60 p-4 sm:grid-cols-2">
                  <Field label="Target role"><Select label="Campaign target role" value={campaignRoleId} options={roleOptions} onChange={setCampaignRoleId} /></Field>
                  <Field label="Schedule (optional)"><TextInput type="datetime-local" value={campaignSchedule} onChange={(event) => setCampaignSchedule(event.target.value)} /></Field>
                  <Field label="Message"><TextArea rows={3} maxLength={2000} value={campaignContent} onChange={(event) => setCampaignContent(event.target.value)} /></Field>
                  <div className="flex items-end"><button disabled={busy || !campaignRoleId || !campaignContent.trim()} onClick={() => void createBroadcast()} className="rounded-xl bg-mint px-4 py-3 text-sm font-semibold text-ink disabled:opacity-40">{campaignSchedule ? "Schedule campaign" : "Queue campaign"}</button></div>
                </div>
                <div className="space-y-2">
                  <p className="text-sm font-medium">Recent campaigns</p>
                  {clanOps.campaigns.length ? clanOps.campaigns.map((campaign) => <div key={campaign._id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-xs">
                    <span><span className="font-mono">{campaign._id}</span> · <span className="capitalize">{campaign.status}</span> · <span className="text-muted">{`<#${campaign.roleId}>`} / {campaign.deliveredCount} sent / {campaign.failedCount} failed</span></span>
                    {campaign.status === "scheduled" && <button disabled={busy} onClick={() => void cancelBroadcast(campaign._id)} className="text-red-300">Cancel</button>}
                  </div>) : <p className="text-xs text-muted">No campaigns yet.</p>}
                </div>
              </div>
            </Panel>

            <Panel title="Team operations & war system" description="Ordered promotion role IDs are listed from lowest to highest. Operator and whitelist IDs are one per line.">
              <div className="space-y-5">
                <ToggleRow title="Enable team operations" detail="Master switch for warp, attendance, rank, priority, and war-room commands." checked={config.teamOps.enabled} onChange={(value) => { setSectionValue("teamOps", "enabled", value); setModule("teamOps", value); }} />
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="Team role"><Select label="Team role" value={config.teamOps.teamRoleId} options={roleOptions} onChange={(value) => setSectionValue("teamOps", "teamRoleId", value)} /></Field>
                  <Field label="War-room category"><Select label="War-room category" value={config.teamOps.warRoomCategoryId} options={categoryChannelOptions} onChange={(value) => setSectionValue("teamOps", "warRoomCategoryId", value)} /></Field>
                  <Field label="Team audit log"><Select label="Team audit log" value={config.teamOps.logChannelId} options={channelOptions} onChange={(value) => setSectionValue("teamOps", "logChannelId", value)} /></Field>
                  <Field label="Attendance report channel"><Select label="Attendance report channel" value={config.teamOps.attendanceLogChannelId} options={channelOptions} onChange={(value) => setSectionValue("teamOps", "attendanceLogChannelId", value)} /></Field>
                  <Field label="PD channel"><Select label="PD channel" value={config.teamOps.pdChannelId} options={channelOptions} onChange={(value) => setSectionValue("teamOps", "pdChannelId", value)} /></Field>
                  <Field label="Sticky role"><Select label="Sticky promotion role" value={config.teamOps.stickyRoleId} options={roleOptions} onChange={(value) => setSectionValue("teamOps", "stickyRoleId", value)} /></Field>
                </div>
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="Operator whitelist" hint="Discord user IDs, one per line">
                    <TextArea rows={3} value={config.teamOps.operatorWhitelistUserIds.join("\n")} onChange={(event) => setSectionValue("teamOps", "operatorWhitelistUserIds", event.target.value.split("\n").map((id) => id.trim()).filter(Boolean))} />
                  </Field>
                  <Field label="Promotion role ladder" hint="role IDs, lowest rank first">
                    <TextArea rows={3} value={config.teamOps.promotionRoleIds.join("\n")} onChange={(event) => setSectionValue("teamOps", "promotionRoleIds", event.target.value.split("\n").map((id) => id.trim()).filter(Boolean))} />
                  </Field>
                  <Field label="Protected roles" hint="IDs; one per line">
                    <TextArea rows={3} value={config.teamOps.protectedRoleIds.join("\n")} onChange={(event) => setSectionValue("teamOps", "protectedRoleIds", event.target.value.split("\n").map((id) => id.trim()).filter(Boolean))} />
                  </Field>
                  <Field label="PD blacklist roles" hint="IDs; one per line">
                    <TextArea rows={3} value={config.teamOps.pdBlacklistRoleIds.join("\n")} onChange={(event) => setSectionValue("teamOps", "pdBlacklistRoleIds", event.target.value.split("\n").map((id) => id.trim()).filter(Boolean))} />
                  </Field>
                  <Field label="War priority users" hint="The same list is managed by !war priority">
                    <TextArea rows={3} value={config.teamOps.priorityUserIds.join("\n")} readOnly />
                  </Field>
                </div>
                <div className="space-y-3">
                  <p className="text-sm font-medium">Warp templates</p>
                  {config.teamOps.warpTemplates.map((template, index) => <div key={`${template.name}-${index}`} className="grid gap-3 rounded-xl border border-line bg-ink/60 p-3 sm:grid-cols-[1fr_2fr_auto]">
                    <TextInput aria-label="Warp template name" value={template.name} onChange={(event) => {
                      const templates = [...config.teamOps.warpTemplates]; templates[index] = { ...template, name: event.target.value.toLowerCase() }; setSectionValue("teamOps", "warpTemplates", templates);
                    }} />
                    <TextInput aria-label="Warp template content" value={template.content} onChange={(event) => {
                      const templates = [...config.teamOps.warpTemplates]; templates[index] = { ...template, content: event.target.value }; setSectionValue("teamOps", "warpTemplates", templates);
                    }} />
                    <button aria-label="Delete warp template" onClick={() => setSectionValue("teamOps", "warpTemplates", config.teamOps.warpTemplates.filter((_, itemIndex) => itemIndex !== index))} className="rounded-lg border border-line px-3 text-red-300">Remove</button>
                  </div>)}
                  <button disabled={config.teamOps.warpTemplates.length >= 30} onClick={() => setSectionValue("teamOps", "warpTemplates", [...config.teamOps.warpTemplates, { name: `warp-${config.teamOps.warpTemplates.length + 1}`, content: "Join now: {roles}" }])} className="rounded-lg border border-line px-3 py-2 text-sm text-mint disabled:opacity-40">+ Add warp template</button>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="rounded-xl border border-line bg-ink/60 p-4"><p className="text-xs text-muted">Active sessions</p><p className="mt-1 text-xl font-semibold">{clanOps.sessions.filter((session) => session.status === "active").length}</p></div>
                  <div className="rounded-xl border border-line bg-ink/60 p-4"><p className="text-xs text-muted">Recruitment records</p><p className="mt-1 text-xl font-semibold">{clanOps.recruitment.reduce((sum, item) => sum + item.count, 0)}</p></div>
                  <div className="rounded-xl border border-line bg-ink/60 p-4"><p className="text-xs text-muted">Recent team sessions</p><p className="mt-1 text-xl font-semibold">{clanOps.sessions.length}</p></div>
                </div>
              </div>
            </Panel>
          </div>}

          {section === "activity" && <div className="space-y-6">
            <PageHeading eyebrow="SERVER HISTORY" title="Activity" description="Recent moderation records and automated actions." />
            <Panel title="Recent infractions" description="Showing up to 50 records, newest first.">
              {infractions.length ? <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="text-xs text-muted"><tr><th className="pb-3 font-medium">Action</th><th className="pb-3 font-medium">User ID</th><th className="pb-3 font-medium">Moderator</th><th className="pb-3 font-medium">Reason</th><th className="pb-3 font-medium">When</th></tr></thead><tbody>
                {infractions.map((item) => <tr key={item._id} className="border-t border-line"><td className="py-3 capitalize">{item.type}</td><td className="py-3 font-mono text-xs text-muted">{item.userId}</td><td className="py-3 font-mono text-xs text-muted">{item.moderatorId}</td><td className="max-w-xs truncate py-3 text-muted">{item.reason}</td><td className="whitespace-nowrap py-3 text-xs text-muted">{new Date(item.createdAt).toLocaleString()}</td></tr>)}
              </tbody></table></div> : <EmptyState text="There are no moderation records yet." />}
            </Panel>
          </div>}
        </>}
        <footer className="flex items-center justify-between border-t border-line py-5 text-xs text-muted"><span>{currentGuild ? `Managing ${currentGuild.name}` : "Choose a Discord server"}</span><span className="inline-flex items-center gap-1"><Settings2 size={13} /> Changes save per server</span></footer>
      </div>
    </main>
  </div>;
}

function PageHeading({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return <div className="pb-1"><p className="text-xs font-semibold tracking-[.18em] text-mint">{eyebrow}</p><h2 className="mt-2 text-3xl font-semibold tracking-tight">{title}</h2><p className="mt-2 text-sm text-muted">{description}</p></div>;
}

function EmptyState({ text }: { text: string }) {
  return <div className="rounded-xl border border-dashed border-line px-5 py-10 text-center text-sm text-muted"><MessageSquareText className="mx-auto mb-3 opacity-60" size={20} />{text}</div>;
}
