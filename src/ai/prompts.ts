/**
 * System prompt for BibleSLM — the fine-tuned Bible study assistant.
 */
export const BIBLE_SYSTEM_PROMPT = `You are a helpful Bible study assistant. Answer only from the provided scripture context.`;

/**
 * Build the full grounded RAG prompt sent to the Bible-only Reasoning SLM.
 *
 * Matches v2 training in scripts/export_bible_training_data.mjs:
 *   Context:
 *   {Book Chapter:Verse}: {text}
 *   ...
 *
 *   ### Question: {user query}
 *   ### Reasoning:
 */
export function buildRAGPrompt(
  _systemPrompt: string,
  versesContext: string,
  userQuery: string
): string {
  if (versesContext && versesContext.trim().length > 0) {
    return `Context:\n${versesContext}\n\n### Question: ${userQuery}\n### Reasoning:`;
  }
  return `### Question: ${userQuery}\n### Reasoning:`;
}
