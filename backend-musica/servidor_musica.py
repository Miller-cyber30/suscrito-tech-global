@app.get("/api/stream-sc")
def stream_soundcloud(url: str = Query(..., min_length=1)):
    ydl_opts = {
        "format": "bestaudio/best",
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "skip_download": True,
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=False)
            audio_url = info.get("url")
            if not audio_url:
                raise HTTPException(status_code=404, detail="No se encontro flujo de audio en SoundCloud")

        req = urllib.request.Request(
            audio_url,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
                "Referer": "https://soundcloud.com/",
            },
        )
        remote = urllib.request.urlopen(req, timeout=25)

        def iter_chunks():
            try:
                while True:
                    chunk = remote.read(64 * 1024)
                    if not chunk:
                        break
                    yield chunk
            finally:
                remote.close()

        return StreamingResponse(
            iter_chunks(),
            media_type="audio/mpeg",
            headers={"Accept-Ranges": "none", "Cache-Control": "no-cache"},
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))
