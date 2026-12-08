#!/usr/bin/env node

"use strict";

const Tilda = require("tilda")
    , WritableStream = require("streamp").writable
    , tinyreq = require("tinyreq")
    , matchAll = require("match-all")
    , path = require("path")
    ;

// Google Fonts serves a different font format depending on the user agent
const USER_AGENTS = {
    woff2: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
  , woff: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/42.0.2311.135 Safari/537.36 Edge/12.10240"
  , ttf: ""
}

const SUPPORTED_FORMATS = Object.keys(USER_AGENTS)

const cli = new Tilda(`${__dirname}/../package.json`, {
    args: [
        {
            name: "url"
          , desc: "The Google APIs url."
          , required: true
        }
    ],
    options: [
        {
            opts: ["formats", "f"]
          , desc: `Comma-separated list of font formats to download, the preferred one first (supported: ${SUPPORTED_FORMATS.join(", ")}).`
          , name: "formats"
          , default: "woff2"
        }
      , {
            opts: ["output", "o"]
          , desc: "The directory where the font files are saved (default: fonts/<font-name>/<version>)."
          , name: "dir"
        }
      , {
            opts: ["css", "c"]
          , desc: "The path of the generated CSS file (default: google-fonts-<timestamp>.css)."
          , name: "path"
        }
    ],
    examples: [
        "google-font-downloader https://fonts.googleapis.com/css?family=Open+Sans:400,400i,700,700i"
      , "google-font-downloader https://fonts.googleapis.com/css?family=Open+Sans -f woff2,woff"
      , "google-font-downloader https://fonts.googleapis.com/css?family=Open+Sans -o assets/fonts -c assets/css/fonts.css"
    ]
})

cli.main(action => {
    const url = action.args.url
        , formats = String(action.options.formats.value).split(",").map(c => c.trim().toLowerCase()).filter(Boolean)
        , outputDir = action.options.output.value
        , cssPath = action.options.css.value || `google-fonts-${Date.now()}.css`
        , cssDir = path.dirname(path.resolve(cssPath))
        ;

    const unsupported = formats.filter(c => !SUPPORTED_FORMATS.includes(c))
    if (!formats.length || unsupported.length) {
        return cli.exit(new Error(`Unsupported font format(s): ${unsupported.join(", ") || "none provided"}. Supported formats: ${SUPPORTED_FORMATS.join(", ")}.`))
    }

    const getLocalPath = remote => outputDir
        ? path.join(outputDir, path.basename(remote))
        : `fonts/${remote.split("/").slice(4).join("/")}`

    // The font urls in the CSS file are relative to the CSS file location
    const getCssUrl = local => path.relative(cssDir, path.resolve(local)).split(path.sep).join("/")

    const downloadFont = font => new Promise(res => {
        const req = tinyreq({ url: font.remote, encoding: null, headers: { "user-agent": font.userAgent } })
            , stream = new WritableStream({ path: font.local, flags: "w" })

        req.on("data", data => {
            stream.write(data)
        }).on("error", e => {
            console.error("Failed to download " + font.remote)
            console.error(e)
            res()
        }).on("end", () => {
            console.log(`Downloaded ${font.remote} in ${font.local}`)
            stream.end()
            res()
        })
    })

    const fetchFormat = format => {
        const userAgent = USER_AGENTS[format]
        console.log(`Getting the external CSS (${format}): ${url}`)
        return tinyreq({
            url,
            headers: {
                "user-agent": userAgent
            }
        }).then(body => {
            const matchFontFilesRegex = /url\((https\:\/\/fonts\.gstatic\.com\/[^)]*)\) format/gm
            const fontUrls = matchAll(body, matchFontFilesRegex).toArray().filter((c, i, arr) => arr.indexOf(c) === i)

            let localStylesheet = body
            const fonts = fontUrls.map(remote => {
                const local = getLocalPath(remote)
                localStylesheet = localStylesheet.split(remote).join(getCssUrl(local))
                return { remote, local, userAgent }
            })

            console.log(`Detected ${fonts.length} ${format} font files to download.`)
            return Promise.all(fonts.map(downloadFont)).then(() => localStylesheet)
        })
    }

    Promise.all(formats.map(fetchFormat)).then(stylesheets => {
        // The rules defined later take priority in the browser, so the
        // preferred format (the first one) is written last. Browsers which do
        // not support it fall back to the rules defined before.
        const css = stylesheets.reverse().join("\n")
            , cssStream = new WritableStream({ path: cssPath, flags: "w" })

        console.log(`Writting the CSS into ${cssPath}`)
        cssStream.end(css)
    }).catch(e => cli.exit(e))
});
