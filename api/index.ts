import { createApiApp } from '../server/apiApp.ts';

// Vercel Serverless Function entry point handling all /api/* routes via vercel.json rewrites
const app = createApiApp();

export default app;
