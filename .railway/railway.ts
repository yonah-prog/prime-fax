import { defineRailway, github, project, service } from "railway/iac";
// This repository manages only its own resources in the environment. Other
// repositories export their own partial name.
// See https://docs.railway.com/infrastructure-as-code#multi-repo-projects
export const partial = "prime-fax";
export default defineRailway(() => {
  const primeFax = service("prime-fax", {
    source: github("yonah-prog/prime-fax", { branch: "main", checkSuites: false }),
    build: { buildEnvironment: "V3", builder: "NIXPACKS" },
    start: "npm run db:migrate && next start -p ${PORT:-3000}",
    healthcheck: "/api/health",
    healthcheckTimeout: 60,
    replicas: { "sfo": 1 },
    domains: ["fax.premierhealth360.com"],
  });

  return project("resplendent-prosperity", {
    variables: { managed: false },
    resources: [primeFax],
  });
});
