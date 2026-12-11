import { expect, it } from "vitest";
import { departmentAllowed } from "./department-permissions";

it.each(["progettazione", "produzione"] as const)("%s: Nessuno blocks viewing and editing", (scope) => {
  const p = { [`${scope}_tappezzeria`]: "none" as const };
  expect(departmentAllowed(p, false, scope, "tappezzeria", "read", true)).toBe(false);
  expect(departmentAllowed(p, false, scope, "tappezzeria", "write", true)).toBe(false);
});
it.each(["progettazione", "produzione"] as const)("%s: Vedi does not allow editing", (scope) => {
  const p = { [`${scope}_stampa_3d`]: "read" as const };
  expect(departmentAllowed(p, false, scope, "stampa3d", "read", true)).toBe(true);
  expect(departmentAllowed(p, false, scope, "stampa3d", "write", true)).toBe(false);
});
it.each(["progettazione", "produzione"] as const)("%s: Modifica preserves existing access boundaries", (scope) => {
  const p = { [`${scope}_stampa`]: "write" as const };
  expect(departmentAllowed(p, false, scope, "stampa", "write", true)).toBe(true);
  expect(departmentAllowed(p, false, scope, "stampa", "write", false)).toBe(false);
});
it("keeps scopes independent and preserves unconfigured departments", () => {
  expect(departmentAllowed({ progettazione_stampa: "none" }, false, "produzione", "stampa", "write", true)).toBe(true);
  expect(departmentAllowed({}, false, "progettazione", "stampa", "read", false)).toBe(false);
  expect(departmentAllowed({ produzione_stampa: "none" }, true, "produzione", "stampa", "write", true)).toBe(true);
});