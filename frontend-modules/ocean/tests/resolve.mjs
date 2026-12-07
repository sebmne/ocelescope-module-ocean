// Lets Node run the TypeScript sources as they are: they leave out the extension
// of what they import, as bundlers find it.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    const isOwn = specifier.startsWith(".") && !/\.\w+$/.test(specifier);
    return next(isOwn ? `${specifier}.ts` : specifier, context);
  },
});
