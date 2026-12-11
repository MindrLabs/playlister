def ffmpeg_failure(code, message):
    tail = "\n".join(message.strip().splitlines()[-10:])
    return RuntimeError(f"ffmpeg exited with code {code}: {tail}")
