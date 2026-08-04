const express = require("express");
const path = require("path");
const EventEmitter = require("events");

const app = express();
app.use(express.json());

// DB simulation
const orderDb = [];
let orderCount = 0;

// Event Emitter for DB change stream simulation
const orderEventEmitter = new EventEmitter();

// Background worker simulating DB inserts every 6 seconds
setInterval(() => {
  orderCount++;
  const newOrder = {
    id: orderCount,
    item: `Item ${orderCount}`,
    timestamp: new Date().toLocaleTimeString()
  };

  orderDb.push(newOrder);
  orderEventEmitter.emit("newOrder", newOrder); // Emitting "newOrder"

  console.log("DB WORKER: New order added to DB:", newOrder);
}, 6000);

// Request logger middleware
app.use((req, res, next) => {
  console.log(`${req.method} ${req.url}`);
  next();
});

// Serve HTML file
app.get("/polling", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/sse", (req, res) => {
  res.sendFile(path.join(__dirname, "sse.html"));
});

// 1. SHORT POLLING ENDPOINT
app.get("/api/short-poll", (req, res) => {
  res.json({
    timestamp: new Date().toLocaleTimeString(),
    message: "Short poll response (instant)"
  });
});

// 2. LONG POLLING ENDPOINT (Driven by EventEmitter / DB Simulation)
app.get("/api/long-poll/orders", (req, res) => {
  let isResolved = false;

  const onNewOrder = (order) => {
    if (!isResolved) {
      isResolved = true;
      clearTimeout(timeoutId);
      orderEventEmitter.removeListener("newOrder", onNewOrder);

      console.log(`[HTTP 200] Responding to long-poll client with order #${order.id}`);
      res.json({
        status: "new_data",
        timestamp: order.timestamp,
        message: `New Order Created: ${order.item}`
      });
    }
  };

  // Subscribe to the background event
  orderEventEmitter.on("newOrder", onNewOrder);

  // Safety net timeout (30 seconds)
  const timeoutId = setTimeout(() => {
    if (!isResolved) {
      isResolved = true;
      orderEventEmitter.removeListener("newOrder", onNewOrder);
      console.log(`[HTTP TIMEOUT] Closing long-poll request.`);
      res.json({
        status: "timeout",
        timestamp: new Date().toLocaleTimeString(),
        message: "No new events arrived in 30s."
      });
    }
  }, 30000);

  // Clean up if client disconnects early
  req.on("close", () => {
    if (!isResolved) {
      isResolved = true;
      clearTimeout(timeoutId);
      orderEventEmitter.removeListener("newOrder", onNewOrder);
      console.log(`[CLIENT DISCONNECT] Connection closed by user.`);
    }
  });
});


// 3 . SSE ENDPOINT (Driven by EventEmitter / DB Simulation)
app.get('/api/stream', (req, res) => {
  // 1. Mandatory HTTP Headers for SSE
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  
  // Flush headers immediately
  res.flushHeaders();

  console.log('Client connected to SSE stream');

  // 2. Send an initial welcome event
  res.write(`data: ${JSON.stringify({ message: "Connected to live stream!" })}\n\n`);

  // 3. Stream periodic updates every 2 seconds
  let count = 0;
  const intervalId = setInterval(() => {
    count++;
    const payload = {
      id: count,
      timestamp: new Date().toLocaleTimeString(),
      message: `Live update #${count} from server`
    };

    // SSE Format: Must start with "data: " and end with "\n\n"
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  }, 2000);

  


  // 4. Custom named event (optional example)
  const alertId = setTimeout(() => {
    res.write(`event: specialAlert\n`);
    res.write(`data: ${JSON.stringify({ alert: "Special system alert triggered!" })}\n\n`);
  }, 5000);

  // 5. Clean up timers if client closes connection
  req.on('close', () => {
    console.log('Client disconnected from SSE stream');
    clearInterval(intervalId);
    clearTimeout(alertId);
    res.end();
  });
});


app.listen(3000, () => {
  console.log("Server is running on http://localhost:3000");
});