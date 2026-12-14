import express = require('express');
import { ExpressAdapter } from '@nestjs/platform-express';
import { createApp } from '../src/create-app';

let serverPromise: Promise<express.Application> | undefined;

async function createServer(): Promise<express.Application> {
  const expressApp = express();
  const app = await createApp(new ExpressAdapter(expressApp));
  await app.init();
  return expressApp;
}

export default async function handler(
  request: express.Request,
  response: express.Response,
): Promise<void> {
  serverPromise ??= createServer();
  const server = await serverPromise;
  server(request, response);
}
