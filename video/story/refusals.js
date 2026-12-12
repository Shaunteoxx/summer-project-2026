// Serves `app`, naming every answer outside 2xx through `log`.
export const nameRefusals = (app, log) => (req, res) => {
  // Express rewrites req.url as it goes down its routers.
  const { method, url } = req;
  res.on("finish", () => {
    if (res.statusCode >= 300 && res.statusCode !== 304) {
      log(`${res.statusCode} ${method} ${url}`);
    }
  });
  app(req, res);
};
