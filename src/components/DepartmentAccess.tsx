import type { ReactNode } from "react";
import { usePermissions } from "@/hooks/usePermissions";
import { ReadOnlyBoundary } from "@/components/ReadOnlyBoundary";

export const DepartmentAccess = ({ department, children }: { department: string; children: ReactNode }) => {
  const { canDepartment, loading } = usePermissions();
  if (loading) return <p className="p-6">Caricamento…</p>;
  if (!canDepartment("progettazione", department)) return <p role="alert" className="p-6 text-muted-foreground">Non hai accesso a questo reparto.</p>;
  const writable = canDepartment("progettazione", department, "write");
  return (
    <ReadOnlyBoundary readOnly={!writable} className="min-w-0 m-0 border-0 p-0">
      {!writable && <p className="p-3 text-muted-foreground">Reparto in sola lettura</p>}
      {children}
    </ReadOnlyBoundary>
  );
};