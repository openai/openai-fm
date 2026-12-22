# Start OpenAI.fm locally with OPENAI_API_KEY set on the server.
curl --fail --silent --show-error \
  "${OPENAI_FM_URL:-http://127.0.0.1:3000}/api/generate" \
  --data-urlencode 'voice=marin' \
  --data-urlencode 'input=Hello from OpenAI FM.' \
  --data-urlencode 'prompt=Speak clearly.' \
  --output speech.wav
