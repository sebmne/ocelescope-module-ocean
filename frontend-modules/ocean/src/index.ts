import { defineModule, defineModuleRoute } from "@ocelescope/core";
import dynamic from "next/dynamic";
import WaveIcon from "./assets/WaveIcon";

// Pages are built from r4pm components, which load stylesheets and reach for
// `document` as they are imported: they stay out of the server render.
const ConfigPage = dynamic(() => import("./pages/ConfigPage"), { ssr: false });
const QuantitiesPage = dynamic(() => import("./pages/QuantitiesPage"), { ssr: false });

// The module's table of contents: every page, and how it appears in the navigation.
export default defineModule({
  name: "ocean",
  label: "OCEAn",
  description: "Object-centric emission analysis.",
  authors: [{ name: "Menne, Sebastian" }],
  routes: [
    defineModuleRoute({
      name: "config",
      label: "Config",
      requiresOcel: true,
      component: ConfigPage,
    }),
    defineModuleRoute({
      name: "quantities",
      label: "Quantities",
      requiresOcel: true,
      component: QuantitiesPage,
    }),
  ],
  icon: WaveIcon,
});
