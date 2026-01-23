# Render Deployment Guide

## Quick Setup Steps

### 1. Push to GitHub
```bash
git init
git add .
git commit -m "Initial commit"
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO_NAME.git
git push -u origin main
```

### 2. Create Render Web Service

1. Go to https://render.com and sign up/login
2. Click **"New +"** → **"Web Service"**
3. Connect your GitHub repository
4. Configure the service:

   **Basic Settings:**
   - **Name**: `zone-admin` (or your choice)
   - **Environment**: `Node`
   - **Region**: Choose closest to you
   - **Branch**: `main` (or your default branch)
   - **Root Directory**: (leave empty)
   - **Runtime**: `Node`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`

   **Environment Variables:**
   Add these in the "Environment" section:
   ```
   ADMIN_TOKEN=your_secret_admin_token_here
   GMAPS_API_KEY=your_google_maps_api_key
   NODE_ENV=production
   ```
   
   **Note:** `ZONES_H_PATH` is optional - leave it unset if you don't need zones.h generation on Render.

5. Click **"Create Web Service"**

### 3. Wait for Deployment

- Render will build and deploy your app
- First deployment takes ~5-10 minutes
- Your app will be live at: `https://your-app-name.onrender.com`

### 4. Access Your App

- **Login page**: `https://your-app-name.onrender.com/login.html`
- **Admin page**: `https://your-app-name.onrender.com/admin.html`
- **Client page**: `https://your-app-name.onrender.com/client.html`

## Important Notes

### File Persistence
- `zones.json` will persist on Render's disk storage
- Data survives restarts and redeployments
- If you need to reset, delete the file via Render's shell or redeploy

### Environment Variables
- Keep `ADMIN_TOKEN` secret and strong
- Never commit `.env` file to GitHub
- Update variables in Render dashboard if needed

### Free Tier Limits
- **750 hours/month** (enough for 24/7 operation)
- **512 MB RAM**
- **Spins down after 15 min inactivity** (first request after spin-down takes ~30s)

### Custom Domain (Optional)
- Render supports custom domains on free tier
- Add in your service settings → "Custom Domains"

## Troubleshooting

### App won't start
- Check build logs in Render dashboard
- Verify all environment variables are set
- Check that `package.json` has correct start script

### zones.json not persisting
- Render's disk is persistent, but verify file is in project root
- Check file permissions in Render shell

### CORS issues
- Server already configured for CORS
- If issues persist, check Render logs

## Updating Your App

1. Push changes to GitHub
2. Render automatically redeploys
3. Or manually trigger redeploy in dashboard
