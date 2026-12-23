const { Server } = require("socket.io");
const { authenticate } = require("./middleware/auth");
const parse = require("cookie-parser")();
let io;
exports.initSocket = (server, origin) => {
  io = new Server(server, {
    allowRequest: (req, done) =>
      done(null, !req.headers.origin || req.headers.origin === origin),
  });
  io.use((socket, next) =>
    parse(socket.request, {}, async () => {
      try {
        const { user, exp } = await authenticate(
          socket.request.cookies.urban_session,
        );
        socket.data = { id: String(user.id), exp };
        next();
      } catch {
        next(Error("Unauthorized"));
      }
    }),
  );
  io.on("connection", (socket) => {
    socket.join(socket.data.id);
    const timer = setTimeout(
      () => socket.disconnect(true),
      socket.data.exp * 1000 - Date.now(),
    );
    socket.on("disconnect", () => clearTimeout(timer));
  });
  return io;
};
exports.getIO = () => io;
