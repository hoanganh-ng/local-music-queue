const only = (name, from, allowed) => ({
  name,
  severity: "error",
  from: { path: from },
  to: { pathNot: allowed }
});

module.exports = {
  forbidden: [
    only("domain-inward", "^packages/core/src/domain/", "^packages/core/src/domain/"),
    only("ports-inward", "^packages/core/src/ports/", "^packages/core/src/(ports|domain)/"),
    only("usecases-inward", "^packages/core/src/usecases/", "^packages/core/src/(usecases|ports|domain)/"),
    only("core-closed", "^packages/core/src/", "^packages/core/src/"),
    only("protocol-alone", "^packages/protocol/src/", "^packages/protocol/src/|node_modules"),
    {
      name: "apps-apart",
      severity: "error",
      from: { path: "^apps/([^/]+)/" },
      to: { path: "^apps/", pathNot: "^apps/$1/" }
    },
    {
      name: "web-core-types-only",
      severity: "error",
      from: { path: "^apps/web/" },
      to: { path: "^packages/core/", dependencyTypesNot: ["type-only"] }
    },
    {
      name: "resolvable",
      severity: "error",
      from: { pathNot: "^apps/cloud/" },
      to: { couldNotResolve: true }
    },
    {
      name: "resolvable-cloud",
      severity: "error",
      from: { path: "^apps/cloud/" },
      to: { couldNotResolve: true, pathNot: "^cloudflare:(workers|test)$" }
    }
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.base.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import"],
      extensions: [".ts", ".tsx", ".js"]
    }
  }
};
