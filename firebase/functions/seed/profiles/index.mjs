// Registry of demo profiles. Each module exports `{ build }`, a pure function
// of { clock, timezone, locale } that returns a declarative spec (see core.mjs
// writeOrg for the accepted shape). Adding a profile is: write the module,
// register it here.
import auroraStudio from "./aurora-studio.mjs";
import weddingFilms from "./wedding-films.mjs";
import podcastNetwork from "./podcast-network.mjs";
import socialAgency from "./social-agency.mjs";

export const PROFILES = {
  "aurora-studio": auroraStudio,
  "wedding-films": weddingFilms,
  "podcast-network": podcastNetwork,
  "social-agency": socialAgency,
};
