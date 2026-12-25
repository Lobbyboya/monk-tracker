# Google Calendar

The **Agenda** (Calendar) page can show the events from the primary calendar of your Google account. Access is read-only. The app does not create, change or delete anything on Google. The integration only exists in the personal profile, never in the demo one.

The app's interface is in Brazilian Portuguese and calls this integration **Google Agenda**. App labels below have a translation in parentheses. Google Cloud labels are given in English.

## Prepare the OAuth client

The app does not come with credentials. You need to create your own client, once.

1. In [Google Cloud](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com), create or choose a project and enable the **Google Calendar API**.
2. In **Google Auth Platform**, set the app's user type to **External** and add your email under **Audience › Test users**.
3. In **Clients**, create a client of type **Desktop app** and download the JSON.
4. In your personal profile, open **Agenda › Conectar** (Calendar › Connect) and select the file.

The app copies the client ID and secret to `~/.config/monk-tracker/google-client.json`, with 0600 permissions. You can also put the downloaded JSON directly at that path. After that, you can delete the original file.

While the project is in **Testing**, Google ends the authorization after 7 days and you need to connect again.

## Connect

Check the account's email and authorize in the browser within 5 minutes. If a different account is authorized, the app refuses the connection, revokes the permission it received and stores nothing.

The permissions requested are `openid`, `email` (to check the account) and `calendar.events.readonly`.

## Usage

- Google events have a **Google** tag, are included in the counts and cannot be edited in the app.
- Each occurrence of a recurring event appears on its own day. Events that last several days appear on all of them.
- Canceled events, declined invitations and working locations are left out.
- If a local event has the same title, day and time as a Google one, only the local event is shown.
- Events update automatically every 15 minutes, when the calendar is opened or the window gets focus. **Atualizar** (Update) checks right away.
- Events from 31 days ago to 93 days ahead are stored. Weeks outside that period are fetched as you browse and are not saved.
- Other calendars in the account are not read.

## Where the data is stored

| Data | Location |
| --- | --- |
| Optional email suggestion | `~/.config/monk-tracker/calendar-account`, in plain text |
| Email and refresh token | System keyring, through `secret-tool` |
| OAuth client | `~/.config/monk-tracker/google-client.json` |
| Copy of the events and email | Personal profile in `dados.json`, in plain text |

Tokens never reach the JavaScript interface. The access token is not saved. **Desconectar** (Disconnect) revokes the authorization, clears the keyring and deletes the copy of the events. The client file stays.

Without internet, the revocation is not completed and the app tells you so. Remove the access at [myaccount.google.com/connections](https://myaccount.google.com/connections).

## For developers

`google::handle` in `src/google.rs` handles `status`, `configure`, `console`, `connect`, `cancel`, `events` and `disconnect`. The calls block and must run outside the interface thread. `cancel` needs to run in parallel with `connect`. With the `smoke` feature, the module does not access the keyring or the network.

See [OAuth for desktop apps](https://developers.google.com/identity/protocols/oauth2/native-app) and [events.list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list).
