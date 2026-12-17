// Lets Node run the engine's TypeScript as-is: Node >= 22.18 strips types natively,
// and this hook resolves the engine's extensionless sibling imports ("./decor") to .ts.
// ponytail: native type stripping only. Ceiling: erasable TypeScript (no enums,
// no parameter properties). Upgrade path: bundle with esbuild if that ever breaks.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (!specifier.startsWith(".") || /\.[cm]?[jt]s$/.test(specifier)) throw error;
      return nextResolve(`${specifier}.ts`, context);
    }
  },
});
