import { handleIsoRequest } from "./handler.mjs";

export default {
  fetch(request, env, ctx) {
    return handleIsoRequest(request, env, ctx);
  },
};
