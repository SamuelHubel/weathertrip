import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import tripRouter from './routes/tripRoutes.js';
import mongoose from 'mongoose';
import authRouter from './routes/authRoutes.js';


dotenv.config();
// without it sign-up saves the user, then fails to sign a token, leaving an account the user can't reach
if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set');


const allowedOrigins = [
  // comma-separated, e.g. "https://www.weathertrip.xyz,https://weathertrip.xyz"
  ...(process.env.FRONTEND_URL || '').split(',').map(s => s.trim()),
  'http://localhost:3000',
].filter(Boolean);



const app = express();
// behind Render's proxy: without this, rate limits see every user as one IP
app.set('trust proxy', 1);
app.use(cors({
  origin: (origin, callback) => {
    // allow curl/Postman (no origin) and whitelisted origins
    if (!origin || allowedOrigins.includes(origin)) 
      return callback(null, true);

    // no CORS headers: the browser blocks the response; an Error here would be a 500 with a stack trace
    callback(null, false);
  },
}));

app.use(express.json());

// dev only (npm run dev): method, path, status, time; never bodies or query strings, they hold searched places
if (process.argv.includes('--log')) {
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => console.log(`${req.method} ${req.path} ${res.statusCode} ${Date.now() - start}ms`));
    next();
  });
}

// health check route
app.get('/', (req, res) => {
  res.json({ status: 'ok', service: 'WeatherTrip API' });
});


app.use('/api/trip', tripRouter);
app.use('/api/auth', authRouter);

// connect to MongoDB using Mongoose
// shortcut: no retry after a failed first connect, restart the server once the database is back
mongoose.connect(process.env.MONGODB_URI)
  .catch((error) => console.error('MongoDB connection failed:', error.message));



// start server
// use PORT from environment variable or default to 5000 (localhost:5000)
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});