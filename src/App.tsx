import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/useAuth";
import { loadRepartiConfig } from "@/lib/reparti";
import { loadMaterialDependencies } from "@/lib/material-dependencies";
loadRepartiConfig();
loadMaterialDependencies();

import { RouteGuard } from "@/components/RouteGuard";
import { usePermissions } from "@/hooks/usePermissions";
import { DepartmentAccess } from "@/components/DepartmentAccess";
import { FloatingHubButton } from "@/components/HubLink";
import { TastieraGlobale } from "@/components/TastieraGlobale";
import Index from "./pages/Index";
import { NotificationDelivery } from "@/components/NotificationDelivery";
import DocumentoPubblico from "./pages/DocumentoPubblico";
import PagaOnline from "./pages/PagaOnline";

const NotFound = lazy(() => import("./pages/NotFound.tsx"));
const Auth = lazy(() => import("./pages/Auth.tsx"));
const ResetPassword = lazy(() => import("./pages/ResetPassword.tsx"));
const BankCallback = lazy(() => import("./pages/BankCallback.tsx"));
const Flow = lazy(() => import("./pages/Flow.tsx"));
const Falegnameria = lazy(() => import("./pages/Falegnameria.tsx"));
const Montaggi = lazy(() => import("./pages/Montaggi.tsx"));
const MontaggiPianificazione = lazy(() => import("./pages/MontaggiPianificazione.tsx"));
const Contabilita = lazy(() => import("./pages/Contabilita.tsx"));
/** La Contabilità ora sta dentro il Gestionale: chi può entrarci viene portato lì; gli altri continuano a vederla nella sua pagina. */
/** Lo stesso per il Magazzino dell'Hub: per chi entra nel Gestionale è la scheda «Scorte e sfridi» dell'area Magazzino. */
const MagazzinoOGestionale = () => {
  const { can, loading } = usePermissions();
  if (loading) return null;
  return can("gestionale") ? <Navigate to="/gestionale?scheda=mag-scorte" replace /> : <MagazzinoView />;
};
const ContabilitaOGestionale = () => {
  const { can } = usePermissions();
  return can("gestionale") ? <Navigate to="/gestionale?scheda=cont-generale" replace /> : <Contabilita />;
};
const AdminUsers = lazy(() => import("./pages/AdminUsers.tsx"));
const Hub = lazy(() => import("./pages/Hub.tsx"));
const MagazzinoView = lazy(() => import("./pages/MagazzinoView.tsx"));
const Marketing = lazy(() => import("./pages/Marketing.tsx"));
const Record = lazy(() => import("./pages/Record.tsx"));
const Dipendenti = lazy(() => import("./pages/Dipendenti.tsx"));
const Gestionale = lazy(() => import("./pages/Gestionale.tsx"));
const ProdDashboard = lazy(() => import("./pages/produzione/ProdDashboard.tsx"));
const ProdBoard = lazy(() => import("./pages/produzione/ProdBoard.tsx"));
const ProdOggi = lazy(() => import("./pages/produzione/ProdOggi.tsx"));
const ProdInventory = lazy(() => import("./pages/produzione/ProdInventory.tsx"));
const ProdFindMaterial = lazy(() => import("./pages/produzione/ProdFindMaterial.tsx"));
const ProdChat = lazy(() => import("./pages/produzione/ProdChat.tsx"));
const ProdLogistica = lazy(() => import("./pages/produzione/ProdLogistica.tsx"));
const ProdAmministrazione = lazy(() => import("./pages/produzione/ProdAmministrazione.tsx"));
const ProdPreparazione = lazy(() => import("./pages/produzione/ProdPreparazione.tsx"));
const ProdAcquisti = lazy(() => import("./pages/produzione/ProdAcquisti.tsx"));
const ProdLog = lazy(() => import("./pages/produzione/ProdLog.tsx"));
const ProdTasks = lazy(() => import("./pages/produzione/ProdTasks.tsx"));
const Unsubscribe = lazy(() => import("./pages/Unsubscribe.tsx"));

const queryClient = new QueryClient();

// Usa HashRouter quando l'app gira sotto file:// (Electron desktop),
// BrowserRouter quando gira in un browser normale.
const Router =
  typeof window !== "undefined" && window.location.protocol === "file:"
    ? HashRouter
    : BrowserRouter;

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <Router>
        <AuthProvider>
          <NotificationDelivery />
          <FloatingHubButton />
          <TastieraGlobale />
          <Suspense fallback={<div className="min-h-screen bg-background p-6 text-sm text-muted-foreground">Caricamento…</div>}>
          <Routes>
            <Route path="/" element={<Navigate to="/hub" replace />} />
            <Route path="/preventivi" element={<RouteGuard page="preventivi"><Index /></RouteGuard>} />
            <Route path="/vendite" element={<Navigate to="/preventivi?tab=magazzino" replace />} />
            <Route path="/tappeti-danza" element={<Navigate to="/preventivi?tab=magazzino&sub=danza" replace />} />
            <Route path="/vernici-ignifughe" element={<Navigate to="/preventivi?tab=magazzino&sub=ignifugo" replace />} />
            <Route path="/pavimentazioni" element={<Navigate to="/preventivi?tab=magazzino&sub=pavimenti" replace />} />
            <Route path="/d/:codice" element={<DocumentoPubblico />} />
            <Route path="/paga/:codice" element={<PagaOnline />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/eb-callback" element={<BankCallback />} />
            <Route path="/hub" element={<Hub />} />
            <Route path="/magazzino" element={<MagazzinoOGestionale />} />
            <Route path="/marketing" element={<Marketing />} />
            <Route path="/record" element={<Record />} />
            <Route path="/dipendenti" element={<RouteGuard page="dipendenti"><Dipendenti /></RouteGuard>} />
            <Route path="/gestionale" element={<RouteGuard page="gestionale"><Gestionale /></RouteGuard>} />
            <Route path="/flow" element={<RouteGuard page="flow"><Flow /></RouteGuard>} />
            <Route path="/falegnameria" element={<RouteGuard page="falegnameria"><DepartmentAccess department="falegnameria"><Falegnameria /></DepartmentAccess></RouteGuard>} />
            <Route path="/montaggi" element={<RouteGuard page="montaggi"><DepartmentAccess department="montaggi"><Montaggi /></DepartmentAccess></RouteGuard>} />
            <Route path="/montaggi-pianificazione" element={<RouteGuard page="pianificazione"><MontaggiPianificazione /></RouteGuard>} />
            <Route path="/contabilita" element={<RouteGuard page="contabilita"><ContabilitaOGestionale /></RouteGuard>} />
            <Route path="/produzione" element={<RouteGuard page="produzione"><ProdDashboard /></RouteGuard>} />
            <Route path="/produzione/board" element={<RouteGuard page="produzione"><ProdBoard /></RouteGuard>} />
            <Route path="/produzione/oggi" element={<RouteGuard page="flow"><ProdOggi /></RouteGuard>} />
            <Route path="/produzione/magazzino" element={<RouteGuard page="produzione"><ProdInventory /></RouteGuard>} />
            <Route path="/produzione/trova-materiale" element={<RouteGuard page="produzione"><ProdFindMaterial /></RouteGuard>} />
            <Route path="/produzione/chat" element={<RouteGuard page="produzione"><ProdChat /></RouteGuard>} />
            <Route path="/produzione/logistica" element={<RouteGuard page="logistica"><ProdLogistica /></RouteGuard>} />
            <Route path="/produzione/preparazione" element={<RouteGuard page="produzione"><ProdPreparazione /></RouteGuard>} />
            <Route path="/produzione/acquisti" element={<RouteGuard page="produzione"><ProdAcquisti /></RouteGuard>} />
            <Route path="/produzione/amministrazione" element={<RouteGuard page="produzione"><ProdAmministrazione /></RouteGuard>} />
            <Route path="/produzione/log" element={<RouteGuard page="produzione"><ProdLog /></RouteGuard>} />
            <Route path="/produzione/tasks" element={<RouteGuard page="flow"><ProdTasks /></RouteGuard>} />
            <Route path="/admin/utenti" element={<AdminUsers />} />
            <Route path="/unsubscribe" element={<Unsubscribe />} />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </AuthProvider>
      </Router>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
