/**
 * Shared Streaming Response Parser
 *
 * Extracts JSON from AI SDK streamed responses. Used by both
 * AIViewBuilder and AskAISection to parse ViewSchema JSON from
 * the data stream protocol (0:"..." text chunks).
 */

/**
 * Parse an AI SDK data stream response into a View object.
 *
 * The AI SDK streams text in its data stream protocol format:
 * - Lines starting with `0:` contain JSON-encoded text chunks
 * - We concatenate all text chunks, strip markdown fences, and parse JSON
 */
export function parseStreamedResponse(content: string): unknown | null {
  try {
    const lines = content.split('\n');
    let jsonContent = '';

    for (const line of lines) {
      if (line.startsWith('0:')) {
        // Extract the JSON string value after "0:"
        const jsonStringPart = line.slice(2);
        try {
          // Use JSON.parse to properly unescape the string
          const unescaped = JSON.parse(jsonStringPart);
          jsonContent += unescaped;
        } catch {
          // Fallback: manual extraction if JSON.parse fails
          const textMatch = line.match(/^0:"(.*)"/);
          if (textMatch) {
            jsonContent += textMatch[1]
              .replace(/\\n/g, '\n')
              .replace(/\\"/g, '"')
              .replace(/\\\\/g, '\\');
          }
        }
      }
    }

    // If no 0: lines found, the response is plain text (AI SDK v6 toTextStreamResponse)
    if (!jsonContent) {
      jsonContent = content;
    }

    // Strip markdown code blocks if present (```json ... ```)
    let cleanedContent = jsonContent;
    const codeBlockMatch = cleanedContent.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (codeBlockMatch) {
      cleanedContent = codeBlockMatch[1].trim();
    }

    // Try to find a JSON object in the content
    const jsonMatch = cleanedContent.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]);
    }

    // Last resort: try parsing the cleaned content directly
    return JSON.parse(cleanedContent);
  } catch (err) {
    console.error('Failed to parse streamed response:', err);
    console.error('Content preview:', content.substring(0, 500));
    return null;
  }
}
