# Connect Claude Desktop

1. Build and start the app, and leave it running:

   ```powershell
   pnpm dev
   ```

2. In Claude Desktop, open **Settings > Developer > Edit Config** and add this server. Keep any
   servers already listed, and change the path if the repository lives elsewhere.

   ```json
   {
     "mcpServers": {
       "video-editor": {
         "command": "node",
         "args": ["D:\\Video Editor\\apps\\mcp-server\\dist\\main.js"]
       }
     }
   }
   ```

3. Quit Claude Desktop completely (from the system tray) and open it again.
4. Open http://127.0.0.1:5173 and ask Claude: _Add the text "Hello" to my video._

The text should appear in the browser within 1 second of Claude running the tool.

Claude can read your media and timeline, edit it, look at frames, undo and export. Try, for
example: _Make a 15 second reel from my clips, cut on the beat of my song._ What Claude changes is
outlined in orange.

After updating the app, quit and reopen Claude Desktop so it sees new tools.
