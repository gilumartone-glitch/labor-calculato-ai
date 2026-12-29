import { Link, Navigate } from "react-router-dom";
import { Calculator, Workflow, Landmark, LogOut, Loader2, ShieldCheck, Factory, Package, Megaphone, HardHat, Hammer, BookMarked, Users, Boxes } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions, PageKey } from "@/hooks/usePermissions";
import { AdminUsersLink } from "@/components/AdminUsersLink";
import { ChangePasswordButton } from "@/components/ChangePasswordButton";
import { UpdateCheckButton } from "@/components/UpdateCheckButton";
import { DownloadDesktopButton } from "@/components/DownloadDesktopButton";
import { ThemeToggle } from "@/components/ThemeToggle";
import { NotificationsBell } from "@/components/produzione/NotificationsBell";

type Tile = {
  key: PageKey;
  label: string;
  description: string;
  to: string;
  Icon: typeof Calculator;
  color: string;
  iconBg: string;
};

const TILES: Tile[] = [
  { key: "preventivi",   label: "Progettazione", description: "Schede progetto multiple: calcolo, listini, materiali",          to: "/preventivi",   Icon: Calculator, color: "bg-[hsl(184_85%_32%)] text-white border-[hsl(184_85%_22%)]", iconBg: "bg-[hsl(184_85%_22%)]" },
  { key: "flow",         label: "Flow", description: "Flow · Pianificazione · Produzione: attività, board, calendario dei cantieri, officina, logistica",                  to: "/produzione/oggi",          Icon: Workflow,   color: "bg-[hsl(225_58%_42%)] text-white border-[hsl(225_58%_28%)]", iconBg: "bg-[hsl(225_58%_28%)]" },
  { key: "contabilita",  label: "Contabilità",   description: "Cassa, competenza e movimenti",                                  to: "/contabilita",  Icon: Landmark,   color: "bg-[hsl(145_42%_34%)] text-white border-[hsl(145_42%_22%)]", iconBg: "bg-[hsl(145_42%_22%)]" },
  
  { key: "dipendenti",   label: "Dipendenti",    description: "Anagrafica dipendenti con reparti, funzione e costi orari", to: "/dipendenti", Icon: Users, color: "bg-[hsl(15_70%_42%)] text-white border-[hsl(15_70%_28%)]", iconBg: "bg-[hsl(15_70%_28%)]" },
  { key: "gestionale",   label: "Gestionale",    description: "Articoli e varianti, bagni e pezze, movimenti di magazzino", to: "/gestionale", Icon: Boxes, color: "bg-[hsl(200_60%_30%)] text-white border-[hsl(200_60%_20%)]", iconBg: "bg-[hsl(200_60%_20%)]" },
];

const Hub = () => {
  const { user, loading: authLoading, signOut } = useAuth();
  const { loading, isAdmin, approved, can } = usePermissions();

  if (authLoading || loading) {
    return (
      <div className="min-h-screen grid place-items-center">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!user) return <Navigate to="/auth" replace />;

  if (!isAdmin && !approved) {
    return (
      <div className="min-h-screen grid place-items-center px-6">
        <div className="max-w-md text-center border-2 border-ink bg-paper p-8 rounded-sm">
          <h1 className="font-display text-2xl font-semibold mb-2">Account in attesa di approvazione</h1>
          <p className="text-sm text-muted-foreground">Un amministratore deve abilitare il tuo account prima che tu possa accedere alle sezioni.</p>
          <button onClick={signOut} className="mt-4 inline-flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground hover:text-ink">
            <LogOut className="w-3 h-3" /> Esci
          </button>
        </div>
      </div>
    );
  }

  // la Contabilità e il Magazzino stanno dentro il Gestionale: i loro pulsanti restano solo a chi nel Gestionale non può entrare.
  // Flow, Pianificazione e Produzione sono un'area sola (stesso menu, diviso in tre gruppi): un pulsante, che porta alla prima parte che la persona può aprire.
  const nelGestionale = can("gestionale", "read");
  const produzioneDa = can("flow", "read") ? "/produzione/oggi" : can("produzione", "read") ? "/produzione" : can("pianificazione", "read") ? "/montaggi-pianificazione" : null;
  const visible = TILES
    .filter((t) => (t.key === "flow" ? produzioneDa !== null : can(t.key, "read")) && !(t.key === "contabilita" && nelGestionale))
    .map((t) => (t.key === "flow" && produzioneDa ? { ...t, to: produzioneDa } : t));
  const showMagazzino = (isAdmin || approved) && !nelGestionale;
  // i pulsanti riempiono la pagina: il numero di colonne segue quanti sono
  const quanti = visible.length + (showMagazzino ? 1 : 0) + (isAdmin || approved ? 2 : 0);
  const colonne = quanti <= 4 ? 2 : quanti <= 6 ? 3 : quanti <= 8 ? 4 : 5;
  

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="app-header border-b-2 border-ink bg-paper">
        <div className="w-full px-3 sm:px-6 lg:px-8 py-3 sm:py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono text-[10px] uppercase tracking-[0.25em] text-primary mb-1">// Officina · Tecnofra</div>
            <h1 className="font-display text-xl sm:text-2xl font-semibold leading-none">Hub</h1>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 -mx-1 sm:mx-0">
            <ThemeToggle />
            <NotificationsBell />
            <UpdateCheckButton />
            <DownloadDesktopButton />
            <ChangePasswordButton variant="outline" />
            <AdminUsersLink variant="outline" />
            <button onClick={signOut} className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs uppercase tracking-wider border-2 border-ink/30 hover:border-ink rounded-sm">
              <LogOut className="w-3 h-3" /> Esci
            </button>
          </div>
        </div>
      </header>

      {/* il marchio «TF» in trasparenza copre tutto il fondo, dalla riga sotto l'intestazione in giù */}
      <main className="relative w-full flex-1 flex flex-col justify-center px-3 sm:px-6 lg:px-8 py-6 sm:py-10">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "url(/icon-512.png)", backgroundSize: "56px 56px", backgroundRepeat: "repeat" }} />

        {visible.length === 0 ? (
          <div className="text-center border-2 border-ink/20 bg-paper p-10 rounded-sm">
            <ShieldCheck className="w-8 h-8 mx-auto mb-3 text-muted-foreground" />
            <h2 className="font-display text-xl font-semibold mb-1">Nessuna sezione abilitata</h2>
            <p className="text-sm text-muted-foreground">Chiedi a un amministratore di assegnarti i permessi.</p>
          </div>
        ) : (
          /* pulsanti a misura media, al centro: né a tutto schermo né piccoli */
          <div className="relative mx-auto w-full max-w-[1500px]">
          <div className="relative grid gap-4 sm:gap-5 grid-cols-1 sm:grid-cols-2 lg:[grid-template-columns:repeat(var(--colonne),minmax(0,1fr))]" style={{ "--colonne": colonne } as React.CSSProperties}>
            {visible.map(({ key, label, description, to, Icon, color, iconBg }) => (
              <Link
                key={key}
                to={to}
                className={`group relative border-2 ${color} p-5 sm:p-6 lg:p-7 rounded-sm shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col min-h-[11rem] lg:min-h-[15rem]`}
              >
                <div className="flex items-start justify-between mb-3">
                  <div className={`w-12 h-12 lg:w-14 lg:h-14 rounded-sm ${iconBg} text-white grid place-items-center`}>
                    <Icon className="w-6 h-6 lg:w-7 lg:h-7" />
                  </div>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-white/70">{key}</span>
                </div>
                <h3 className="font-display text-2xl lg:text-3xl font-semibold leading-tight mb-1 mt-auto">{label}</h3>
                <p className="text-sm lg:text-[15px] text-white/85 pr-14">{description}</p>
                <span className="absolute bottom-4 right-5 font-mono text-[11px] uppercase tracking-widest text-white/60 group-hover:text-white">Apri →</span>
              </Link>
            ))}
            {showMagazzino && (
              <Link
                to="/magazzino"
                className="group relative border-2 bg-[hsl(260_45%_42%)] text-white border-[hsl(260_45%_28%)] p-5 sm:p-6 lg:p-7 rounded-sm shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col min-h-[11rem] lg:min-h-[15rem]"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="w-12 h-12 lg:w-14 lg:h-14 rounded-sm bg-[hsl(260_45%_28%)] text-white grid place-items-center">
                    <Package className="w-6 h-6 lg:w-7 lg:h-7" />
                  </div>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-white/70">magazzino</span>
                </div>
                <h3 className="font-display text-2xl lg:text-3xl font-semibold leading-tight mb-1 mt-auto">Magazzino</h3>
                <p className="text-sm lg:text-[15px] text-white/85 pr-14">Scorte di Laboratorio e Tappezzeria, sotto-soglia e sfridi</p>
                <span className="absolute bottom-4 right-5 font-mono text-[11px] uppercase tracking-widest text-white/60 group-hover:text-white">Apri →</span>
              </Link>
            )}
            {(isAdmin || approved) && (
              <Link
                to="/marketing"
                className="group relative border-2 bg-[hsl(340_72%_44%)] text-white border-[hsl(340_72%_30%)] p-5 sm:p-6 lg:p-7 rounded-sm shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col min-h-[11rem] lg:min-h-[15rem]"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="w-12 h-12 lg:w-14 lg:h-14 rounded-sm bg-[hsl(340_72%_30%)] text-white grid place-items-center">
                    <Megaphone className="w-6 h-6 lg:w-7 lg:h-7" />
                  </div>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-white/70">marketing</span>
                </div>
                <h3 className="font-display text-2xl lg:text-3xl font-semibold leading-tight mb-1 mt-auto">Marketing</h3>
                <p className="text-sm lg:text-[15px] text-white/85 pr-14">Newsletter Mailchimp e rubrica contatti per categoria</p>
                <span className="absolute bottom-4 right-5 font-mono text-[11px] uppercase tracking-widest text-white/60 group-hover:text-white">Apri →</span>
              </Link>
            )}
            {(isAdmin || approved) && (
              <Link
                to="/record"
                className="group relative border-2 bg-[hsl(210_25%_28%)] text-white border-[hsl(210_25%_18%)] p-5 sm:p-6 lg:p-7 rounded-sm shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all flex flex-col min-h-[11rem] lg:min-h-[15rem]"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="w-12 h-12 lg:w-14 lg:h-14 rounded-sm bg-[hsl(210_25%_18%)] text-white grid place-items-center">
                    <BookMarked className="w-6 h-6 lg:w-7 lg:h-7" />
                  </div>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-white/70">record</span>
                </div>
                <h3 className="font-display text-2xl lg:text-3xl font-semibold leading-tight mb-1 mt-auto">Record</h3>
                <p className="text-sm lg:text-[15px] text-white/85 pr-14">Promemoria personali su clienti/fornitori: pagamenti, scadenze, note</p>
                <span className="absolute bottom-4 right-5 font-mono text-[11px] uppercase tracking-widest text-white/60 group-hover:text-white">Apri →</span>
              </Link>
            )}
          </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default Hub;
