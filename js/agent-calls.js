// For AI agents on the teacher's pages (survey/agent.js: the editor; js/survey/results-agent.js: the results of a survey):
//   window.psychoacousticsSurvey  calls in the page, for agents that run scripts in it
//   WebMCP tools                  the same calls as tools, where the browser offers document.modelContext (Chrome, 2026: an
//                                 origin trial, or behind a flag; older previews used navigator.modelContext)
// What can be called on each page is described in survey/ai-guide.md. No DOM code (the tests run it in Node).
//   offerCalls(calls) → a function that takes them away again
//   offerTools([{ name, description, inputSchema, annotations, execute }]) → does this browser take tools?

export const API_NAME = "psychoacousticsSurvey";

export function offerCalls(calls) {
  const api = Object.freeze({ ...calls });
  try { Object.defineProperty(globalThis, API_NAME, { value: api, configurable: true }); } catch { /* the page works without it */ }
  return () => { try { if (globalThis[API_NAME] === api) delete globalThis[API_NAME]; } catch { /* as before */ } };
}

export function offerTools(tools) {
  const mc = (typeof document !== "undefined" && document.modelContext) || (typeof navigator !== "undefined" && navigator.modelContext) || null;
  if (!mc || typeof mc.registerTool !== "function") return false;
  for (const tool of tools) {
    try {
      const r = mc.registerTool(tool);
      if (r && typeof r.catch === "function") r.catch(() => {});
    } catch { /* a browser with another shape of the API: the page works without the tools */ }
  }
  return true;
}
