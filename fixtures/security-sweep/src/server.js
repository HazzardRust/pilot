'use strict';

const http = require('node:http');
const { userFor } = require('./session');
const { sendAvatar } = require('./routes/avatars');
const { sendReport } = require('./routes/reports');

const routes = {
  '/avatar': sendAvatar,
  '/report': sendReport,
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const route = routes[url.pathname];
  if (!route) {
    res.writeHead(404).end();
    return;
  }
  const user = userFor(req.headers.cookie || '');
  if (!user) {
    res.writeHead(401).end();
    return;
  }
  route(user, url.searchParams, res);
});

server.listen(Number(process.env.PORT) || 3000);
