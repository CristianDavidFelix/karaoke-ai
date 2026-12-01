import axios from 'axios';

export const api = axios.create({
  baseURL: '/',
  timeout: 30_000,
});

api.interceptors.response.use(
  (r) => r,
  (err) => {
    console.error('API error:', err?.response?.data || err.message);
    return Promise.reject(err);
  },
);
