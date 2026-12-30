import dotenv from 'dotenv';
dotenv.config();

const parseCorsOrigins = () => {
  const base = [
    'http://localhost:3001',
    'http://localhost:3002',
    'http://localhost:3000',
    'http://localhost:3080',
    'http://127.0.0.1:3000',
    'https://topl.kdcstaging.in',
    'https://kdctopl.kdcstaging.in',
    'https://topl.dev.metaphi.in',
    'https://topl.uat.metaphi.in',
    'http://192.168.1.48:3000',
    'http://192.168.1.57:2000',
  ];
  const extra = (process.env.CORS_EXTRA_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return [...new Set([...base, ...extra])];
};

const getConfigs = () => {
  return {
    morgan: {
      logStyle: 'dev',
    },
    cors: {
      origin: parseCorsOrigins(),
      credentials: true,
    },
    server: {
      name: 'TOPL',
      port: process.env.PORT || 2001,
      baseURl: '/',
      APP_URL: process.env.APP_URL,
      serverId: '1',
      version: 'V1',
      appBaseUrl: '/auth',
    },
    mongo: {
      url: process.env.MONGO_URL,
    },
    jwt: {
      accessSecret: process.env.ACCESS_TOKEN_SECRET,
      accessOptions: {
        expiresIn: process.env.JWT_EXPIRES,
      },
    },
    mail: {
      port: process.env.SMTP_PORT,
      host: process.env.SMPT_HOST,
      userMail: process.env.SMPT_MAIL,
      userPass: process.env.SMPT_PASSWORD,
    },
    salt: {
      salt: process.env.SALT,
    },
    cookie: {
      cookie_expire: process.env.COOKIE_EXPIRE,
    },
    redis: {
      port: process.env.REDIS_PORT || 6379,
    },
  };
};

export default getConfigs;
