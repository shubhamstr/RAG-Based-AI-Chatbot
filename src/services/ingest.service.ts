import fs from 'fs/promises';
// @ts-ignore
import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import { config, VectorDbProvider } from '../config';
import { clearVectorStore, getVectorStore } from './vectorStore.service';

export interface IngestResult {
  totalChunks: number;
  totalEmbeddings: number;
  vectorDb: VectorDbProvider;
  storedInVectorDb: boolean;
  storedInQdrant: boolean;
  storedInPinecone: boolean;
}

/**
 * Ingestion Pipeline: executes all initial RAG steps
 * 1. Extract text from uploaded PDF
 * 2. Split text into manageable chunks
 * 3. Generate vector embeddings
 * 4. Store vectors in the configured Vector DB (Qdrant or Pinecone)
 */
export async function ingestPipeline(file: Express.Multer.File): Promise<IngestResult> {
  // Step 1: Extract text from PDF
  const buffer = await fs.readFile(file.path);
  const pdfData = await pdfParse(buffer);
  const text = (pdfData.text || '').trim();

  // Step 2: Split text into chunks
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: 1000,
    chunkOverlap: 200,
  });
  const docs = await splitter.createDocuments(
    [text],
    [{ source: file.originalname, fileName: file.filename }]
  );

  // Step 3 & 4: Clear previous vectors, then generate embeddings & store in configured Vector DB
  const provider = config.vectorDb.provider;
  let storedInVectorDb = false;

  try {
    await clearVectorStore({ provider });
  } catch (err: any) {
    console.warn(`[${provider}] Warning: Could not clear previous vectors (${err.message})`);
  }

  if (!config.openai.apiKey) {
    console.warn('[OpenAI] OPENAI_API_KEY not configured. Skipping embeddings.');
  } else if (docs.length > 0) {
    try {
      const { vectorStore } = await getVectorStore({ ensureExists: true, provider });
      await vectorStore.addDocuments(docs);
      storedInVectorDb = true;
    } catch (err: any) {
      console.warn(`[${provider}] Warning: Could not store vectors (${err.message})`);
    }
  }

  return {
    totalChunks: docs.length,
    totalEmbeddings: storedInVectorDb ? docs.length : 0,
    vectorDb: provider,
    storedInVectorDb,
    storedInQdrant: provider === 'qdrant' && storedInVectorDb,
    storedInPinecone: provider === 'pinecone' && storedInVectorDb,
  };
}

