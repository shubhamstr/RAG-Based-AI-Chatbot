import { config } from '../config';
import { getVectorStore } from './vectorStore.service';

export interface RetrievedChunk {
  content: string;
  source?: string;
  score?: number;
  metadata?: Record<string, any>;
}

export interface RetrievalResult {
  query: string;
  chunks: RetrievedChunk[];
  context: string;
}

/**
 * Retrieval Pipeline:
 * 1. Takes user query
 * 2. Converts query to embeddings
 * 3. Performs similarity search in the configured Vector DB (Qdrant or Pinecone)
 * 4. Formats and generates context for sending to LLM
 */
export async function retrievalPipeline(
  query: string,
  topK: number = 4
): Promise<RetrievalResult> {
  if (!config.openai.apiKey) {
    console.warn('[Retrieval] OPENAI_API_KEY is not configured. Skipping vector search.');
    return { query, chunks: [], context: '' };
  }

  const provider = config.vectorDb.provider;

  try {
    // 1. Initialize configured vector store (Qdrant or Pinecone)
    const { vectorStore } = await getVectorStore({ ensureExists: false, provider });

    // 2. Similarity search (query is converted to embeddings and matched against vector store)
    const searchResults = await vectorStore.similaritySearchWithScore(query, topK);

    // 3. Extract top K chunks
    const chunks: RetrievedChunk[] = searchResults.map(([doc, score]) => ({
      content: doc.pageContent,
      source: doc.metadata?.source || doc.metadata?.fileName || 'Document',
      score,
      metadata: doc.metadata,
    }));

    // 4. Generate context for sending to LLM
    const context = chunks
      .map((chunk, idx) => `[Source ${idx + 1}: ${chunk.source}]\n${chunk.content}`)
      .join('\n\n---\n\n');

    return {
      query,
      chunks,
      context,
    };
  } catch (err: any) {
    console.warn(`[Retrieval] Failed to retrieve chunks from ${provider}: ${err.message}`);
    return { query, chunks: [], context: '' };
  }
}

