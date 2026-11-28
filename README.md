# Data Fighter

A browser fighting game with six data scientists and four conference stages.

For an offline match, choose **Code → Download ZIP** on GitHub, unzip it, and open `Play Data Fighter.html` in a desktop browser. Choose **Play vs CPU**, pick both fighters and a venue, then select **Start fight**. The offline edition includes the artwork, voices and music.

## Run from source

Install Node.js 22 and run these commands from the repository directory.

```sh
npm ci
npm start
```

Open [the local game](http://127.0.0.1:8764). Use **Training** to try moves with full meters.

| Action | Keyboard |
| --- | --- |
| Move, jump, crouch | Arrow keys or WASD |
| Jab / heavy / throw | J / K / J + K |
| Guard | L or hold away from the opponent |
| Specials / super / taunt | U, I, O / P (when the gold meter is full) / T |
| Fighter’s move list | H |

Touch controls and standard gamepads are supported. Fighter select previews each fighter’s available moves.

## Play a friend

For two browsers on the same computer, stop the solo server. Create a file named `.env.local` in the repository directory with two distinct passwords of your choice.

```dotenv
DF_LOCAL_GATE=1
DF_ROOM_STORE=memory
DF_PLAYER_PASSWORD=your-player-password
DF_ADMIN_PASSWORD=your-admin-password
```

Start the room server with `node --env-file=.env.local serve.mjs`. Open the local game in two browser profiles. Sign in, choose **Play online**, and create a room in one profile. In the other, choose **Join a room** and enter the room code. Each player picks a fighter and presses **Ready to fight**. **Leave room** frees a seat. Signing in with the admin password also enables **Kick opponent**.

For players on separate computers, import the repository into your own Vercel project, connect a private Vercel Blob store, and set `DF_PLAYER_PASSWORD` and `DF_ADMIN_PASSWORD` before deploying. Share your room invite and player password.

Run `npm test` for the unit tests or `npm run build` to rebuild the offline HTML. Music attribution is under **Controls → Credits**. The font license is in [FONT-LICENSE.txt](FONT-LICENSE.txt).
