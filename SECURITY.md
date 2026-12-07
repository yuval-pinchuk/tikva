# Security Documentation

## QR Code Access (`/qr` and `/qr.png`)

These endpoints allow linking a WhatsApp device to the bot owner's account. Access is now protected with authentication.

### Setup

1. Generate a strong secret (32+ random characters):
   ```bash
   openssl rand -base64 32
   ```

2. Add to Render Dashboard → Environment:
   ```
   QR_ACCESS_SECRET=your-generated-secret-here
   ```

3. Redeploy the service.

### Accessing the QR Code

**Option 1: Bearer token (recommended for curl)**
```bash
curl -H "Authorization: Bearer YOUR_SECRET" https://your-app.onrender.com/qr
```

**Option 2: Basic authentication (browser-friendly)**
Open in browser:
```
https://owner:YOUR_SECRET@your-app.onrender.com/qr
```

### Security Notes

- If `QR_ACCESS_SECRET` is not set, the endpoints return 503 and refuse to serve the QR
- Secrets shorter than 16 characters are rejected
- Known weak/default values (e.g., `tikva-it-is-time-to-reset`, `password`, `secret`) are rejected
- Authentication uses constant-time comparison to prevent timing attacks
- Never pass the secret in query strings (they can be logged by proxies and browsers)

## Session Reset Endpoint (`/reset-session`)

Protected with the same security measures as QR access.

### Setup

1. Generate a strong secret (32+ random characters):
   ```bash
   openssl rand -base64 32
   ```

2. Add to Render Dashboard → Environment:
   ```
   SESSION_RESET_SECRET=your-generated-secret-here
   ```

3. Redeploy the service.

### Usage

Send the secret via the `x-reset-secret` header:

```bash
curl -X POST \
  -H "x-reset-secret: YOUR_SECRET" \
  https://your-app.onrender.com/reset-session
```

**Important:** Do NOT pass the secret in query strings. The old `?secret=...` parameter is no longer supported.

## Updated Environment Variables

Add these to your Render service:

```
QR_ACCESS_SECRET=GENERATE_32_PLUS_RANDOM_CHARS_HERE
SESSION_RESET_SECRET=GENERATE_32_PLUS_RANDOM_CHARS_HERE
```

Both are required for the bot to function correctly.

## Additional Security Improvements

1. **Health check** now returns 503 when MongoDB is disconnected
2. **Process-level error handlers** prevent crashes from unhandled rejections
3. **Reconnection logic** properly cleans up old sockets before reconnecting
4. **Command parsing** handles bidi control characters and common punctuation variants
5. **Item limits** enforce maximum item length (100 chars) and list size (200 items)
