
# Jellyfin for webOS
This is a small wrapper around the web interface provided by the server (https://github.com/jellyfin/jellyfin-web) so most of the development happens there.


## About this fork

I am not a native English speaker. Claude (AI) translated my findings into English and helped to write the code.

A fork of [jellyfin/jellyfin-webos](https://github.com/jellyfin/jellyfin-webos), not an official Jellyfin release.

Fixed for every TV:

- The TV signs in as this app, not as "Jellyfin Web" with a second device id.
- The TV stays in the cast menu of the phone after a restart of the server.
- Long playlists play completely and in the order of the playlist, sent from a phone or started on the TV.

Problems on LG TVs this fork helps with:

- The app restarts or runs out of memory while a video with ASS/SSA subtitles plays, often after seeking.
- Scrolling through the library is slow or stutters on an older or cheaper LG TV.
- The TV is missing in the cast menu ("Play on") after a restart of the Jellyfin server.
- The volume control in the Jellyfin phone app does nothing on the TV or on a sound bar connected with ARC.
- A long playlist stops after 300 items, or one sent from a phone does not start or plays in the wrong order.

Tested on an LG UM7100 with webOS 4.10 and Jellyfin 12.4.

Options, in Jellyfin under "Client Settings" in the user menu or on the start page of the app:

| Option | Default | Use |
|---|---|---|
| Lighter images | Automatic | Smaller cover images, no shadows and fades. Faster on small TVs. |
| Styled subtitles as plain text | Automatic | ASS/SSA subtitles without fonts, drawings and animations. Signs are shown at their place in the picture, with about their original size and, if they are easy to read, their original colors. If that is not possible, for example if there are too many, they are shown above the spoken text. Texts at the same time are shown together. Their renderer can use up the memory of a small TV, which then restarts the app. |
| Start the next episode after | As Jellyfin | 5 to 30 seconds instead of the end of the credits. The countdown starts with the credits. If a short scene follows them, a third button skips only the credits. Without credits, or with a long scene after them, the episode plays to its end. |
| After the countdown | Start the next episode | Or skip only the credits, if a short scene follows them. Leave the action for credits in the Jellyfin settings at "Ask to skip", otherwise Jellyfin itself skips that scene. |
| Continue playlists | Off | A playlist continues with the first item you have not watched, started from a phone or with the play button on the TV. Shuffled playlists and a chosen item start as sent. |
| Phone controls the TV volume | On | Volume commands from another Jellyfin app change the TV or the sound bar. Turn it off if the sound becomes too quiet. |
| Sound bar (ARC): highest level | Unknown | Number of volume levels of the sound bar. While unknown, a phone changes the volume only in small steps. |
| Sound bar (ARC): level shown as 100 % | Unknown | Highest level a phone can set. Needs the highest level above. |

"Automatic" turns an option on if the TV reports less than 2 GB of memory. If the TV reports no size, a browser
without WebAssembly (before Chrome 57) counts as small.

Tested on a TV of 2019 (webOS 4.10, 1.5 GB) with a sound bar on ARC.


## Download

The official app, without the changes above:
<p align="center">
<a href="https://us.lgappstv.com/main/tvapp/detail?appId=1030579"><img alt="Enjoy on LG Smart TV" src="https://repo.jellyfin.org/releases/other/lg-badge/LG_BADGE_greyborders_135x40.png"/></a>
<br/>
<em><strong>Note:</strong> If you previously installed the app via Homebrew or Developer mode, you must uninstall that before you can use the store version.</em>
</p>


## License
All Jellyfin webOS code is licensed under the MPL 2.0 license, some parts incorporate content licensed under the Apache 2.0 license. All images are taken from and licensed under the same license as https://github.com/jellyfin/jellyfin-ux.

---

## Development

The general development workflow looks like this:

- Prepare a build environment of your choice (see below)
- Compile an IPK either with the IDE or with ares-package
- Test the app on the emulator or ares-server or install it on your tv by following http://webostv.developer.lge.com/develop/app-test/

There are three ways to create the required build environment:

- Full WebOS SDK Installation
- Docker
- NPM ares-cli

### Full WebOS SDK Installation

- Install the WebOS SDK from http://webostv.developer.lge.com/sdk/installation/

### Docker

A prebuilt docker image is available that includes the build and deployment dependencies, see [Docker Hub](https://ghcr.io/oddstr13/docker-tizen-webos-sdk).

### Managing the ares-tools via npm

This requires `npm`, the Node.js package manager.

Execute the following to install the required WebOS toolkit for building & deployment:

`npm install`

Now you can package the app by running:

`npm run package`

## Building with Docker or WebOS SDK

`dev.sh` is a wrapper around the Docker commands. If you have installed the SDK directly, just omit that part.

```sh
# Build the package via Docker
./dev.sh ares-package --no-minify services frontend
# Build the package with natively installed WebOS SDK
ares-package --no-minify services frontend
```

## Usage
Fill in your hostname, port, and schema and click connect. The app will check for a server by grabbing the manifest and the public serverinfo.
Afterwards, the app hands off control to the hosted webUI.


## Testing
`npm test` runs the automated tests. It needs Node.js 20 or later and no packages.

Testing on a TV requires [registering a LG developer account](https://webostv.developer.lge.com/develop/app-test/preparing-account/) and [setting up the devmode app](https://webostv.developer.lge.com/develop/app-test/using-devmode-app/).

Once you have installed the devmode app on your target TV and logged in with your LG developer account, you need to turn on the `Dev Mode Status` and `Key Server`.
**Make sure** to take a note of the passphrase.

```sh
# Add your TV. The defaults are fine, but I recommend naming it `tv`.
./dev.sh ares-setup-device --search

# This command sets up the SSH key for the device `tv` (Key Server must be running)
./dev.sh ares-novacom --device tv --getkey

# Run this command to verify that things are working.
./dev.sh ares-device-info -d tv

# This command installs the app. Remember to build it first.
./dev.sh ares-install -d tv org.jellyfin.webos_*.ipk

# Launch the app and the web developer console.
./dev.sh ares-inspect -d tv org.jellyfin.webos

# Or just launch the app.
./dev.sh ares-launch -d tv org.jellyfin.webos
```
