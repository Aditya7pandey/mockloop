// /api/peer: live peer mock interviews. Mounted after requireAuth.
import express from 'express';
import {
  joinQueue, roomStream, relaySignal, markReady, finishHalf, leave, reportPartner, askQuestion, markQuestion,
  getSessionView, listSessions, iceServers,
} from './service.js';

export const peerRouter = express.Router();

peerRouter.get('/queue', joinQueue);
peerRouter.get('/ice', (_req, res) => res.json({ iceServers: iceServers() }));
peerRouter.get('/sessions', async (req, res) => res.json({ sessions: await listSessions(req.user.id) }));
peerRouter.get('/sessions/:id', getSessionView);
peerRouter.get('/sessions/:id/events', roomStream);
peerRouter.post('/sessions/:id/signal', relaySignal);
peerRouter.post('/sessions/:id/ready', markReady);
peerRouter.post('/sessions/:id/finish-half', finishHalf);
peerRouter.post('/sessions/:id/leave', leave);
peerRouter.post('/sessions/:id/report', reportPartner);
peerRouter.post('/sessions/:id/questions/:qid/ask', askQuestion);
peerRouter.put('/sessions/:id/questions/:qid/mark', markQuestion);
