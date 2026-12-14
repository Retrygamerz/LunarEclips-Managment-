import { ArrowUpRight, Blocks, ShieldCheck, Sparkles } from "lucide-react";

const apiUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");

export default function Home() {
  return (
    <main className="grid-surface relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute -left-40 top-20 h-96 w-96 rounded-full bg-mint/10 blur-[120px]" />
      <div className="relative mx-auto flex min-h-screen max-w-7xl flex-col px-6">
        <header className="flex items-center justify-between border-b border-line py-6">
          <a className="flex items-center gap-3 font-semibold tracking-tight" href="/">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-mint text-ink"><Blocks size={21} /></span>
            <span>LUNARECLIPS<span className="ml-2 text-xs font-normal text-muted">SERVER CONTROL ROOM</span></span>
          </a>
          <a href={`${apiUrl}/auth/discord`} className="rounded-lg bg-white px-5 py-3 text-sm font-bold text-ink transition hover:bg-mint">
            Sign in with Discord
          </a>
        </header>
        <section className="grid flex-1 items-center gap-14 py-20 lg:grid-cols-[1.05fr_.95fr]">
          <div className="max-w-2xl">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-mint/20 bg-mint/5 px-3 py-1.5 text-xs text-mint">
              <span className="h-1.5 w-1.5 rounded-full bg-mint" />               MADE FOR YOUR COMMUNITY
            </div>
            <h1 className="text-5xl font-semibold leading-[1.08] tracking-[-.05em] sm:text-7xl">
              Your server.<br /><span className="text-mint">Your rules.</span>
            </h1>
            <p className="mt-7 max-w-xl text-lg leading-8 text-muted">
              One dashboard for moderation, member support, welcome messages, roles, and the tools that keep your clan server running smoothly.
            </p>
            <a href={`${apiUrl}/auth/discord`} className="mt-9 inline-flex items-center gap-3 rounded-xl bg-mint px-6 py-4 font-semibold text-ink transition hover:translate-y-[-2px] hover:bg-[#7cf0c4]">
              Connect your Discord <ArrowUpRight size={18} />
            </a>
            <p className="mt-4 text-xs text-muted">Only servers where you have Manage Server access are shown.</p>
          </div>
          <div className="rounded-3xl border border-line bg-panel/90 p-5 shadow-glow sm:p-8">
            <div className="flex items-center justify-between border-b border-line pb-5">
              <div><p className="text-xs uppercase tracking-[.2em] text-muted">Live systems</p><p className="mt-2 text-xl font-medium">The essentials, in sync.</p></div>
              <span className="rounded-full border border-mint/25 px-3 py-1 text-xs text-mint">READY TO CONFIGURE</span>
            </div>
            <div className="space-y-3 pt-5">
              {[
                { icon: ShieldCheck, name: "Community protection", detail: "Moderation · AutoMod · audit trail", color: "text-mint" },
                { icon: Sparkles, name: "Member support", detail: "Custom panels · private tickets", color: "text-violet-300" },
                { icon: Blocks, name: "Server essentials", detail: "Welcome · auto-roles · optional game status", color: "text-sky-300" }
              ].map(({ icon: Icon, name, detail, color }) => (
                <div key={name} className="flex items-center gap-4 rounded-2xl border border-line bg-ink/50 p-4">
                  <span className={`grid h-11 w-11 place-items-center rounded-xl bg-white/5 ${color}`}><Icon size={20} /></span>
                  <div><p className="font-medium">{name}</p><p className="mt-1 text-sm text-muted">{detail}</p></div>
                  <span className="ml-auto h-2 w-2 rounded-full bg-mint" />
                </div>
              ))}
            </div>
            <div className="mt-5 rounded-2xl bg-[#18242e] p-5">
              <p className="text-xs uppercase tracking-[.18em] text-muted">A better kind of admin</p>
              <p className="mt-3 leading-7 text-slate-300">Changes save straight to your server configuration. The bot picks them up as events happen.</p>
            </div>
          </div>
        </section>
        <footer className="border-t border-line py-5 text-xs text-muted">LunarEclips · Community-first server management</footer>
      </div>
    </main>
  );
}
