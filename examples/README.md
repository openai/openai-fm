# Realtime speech examples

These are the files shown in OpenAI.fm. Each one requests a single reading of “Hello from OpenAI FM.” using Marin. For the SDK examples, the app replaces the sample request with the [same reading event it sends on the server](../src/lib/realtime.ts). Python and Ruby supply just the response parameters to the SDK’s `response.create` helper.

Each SDK example takes the voice from the reading request, sends `session.update` and checks the voice in `session.updated` before sending `response.create`. Keeping the session and response voices aligned helps prevent the narrator’s voice from changing after pauses. To try another built-in voice, change the single `"voice"` value in the request.

## Run one example

Turn on [code view](../public/code-view.png) and choose a language from the dropdown. Copy the code to use your current script, voice and direction.

Save the selected file in an empty directory. Set `OPENAI_API_KEY` in your shell for the SDK examples or on the server for cURL. Each run makes a billable API request and overwrites `speech.wav`. Review the script and voice direction before running a shared example.

| Source | Setup | Run |
| --- | --- | --- |
| [Python](speech.py) | Python 3.10+ with `python -m pip install "openai[realtime]==2.45.0"` | `python speech.py` |
| [TypeScript](speech.mts) | Node 22.6+ with `npm install openai@7.81.0` | `node --experimental-strip-types speech.mts` |
| [C#](speech.cs) | .NET 10 restores OpenAI 2.14.0 from the file | `dotnet run speech.cs` |
| [Java](Speech.java) | JDK 17+ and Maven. Copy [pom.xml](pom.xml) alongside the file and run `mvn dependency:build-classpath -Dmdep.outputFile=classpath.txt` | `java -cp "$(cat classpath.txt)" Speech.java` |
| [Go](speech.go) | Go 1.26 with `go mod init speech && go get github.com/openai/openai-go/v4@v4.13.0` | `go run speech.go` |
| [Ruby](speech.rb) | Ruby 3.3 with `gem install openai:0.102.0 async-websocket:0.30.1 openssl:4.1.0` | `ruby speech.rb` |
| [cURL](speech.sh) | [Start OpenAI.fm](../README.md#how-to-run) on port 3000. Set `OPENAI_FM_URL` to use a different server origin. | `sh speech.sh` |

The cURL example posts the same form fields as the browser to [the generation route](../src/app/api/generate/route.ts). The route calls the Node SDK and returns the WAV.

A successful run exits with status zero and produces a nonempty mono, 24 kHz, 16-bit PCM WAV. Listen for the requested words. The model can vary the delivery between runs.

## Check the source

The examples adapt the connection and event handling from the SDK repositories for a standalone text-to-audio request. The links below identify the upstream reference code. The versions in the setup table are the ones used for live verification.

| SDK | Upstream reference |
| --- | --- |
| Python | [Audio events](https://github.com/openai/openai-python/blob/v2.45.0/examples/realtime/push_to_talk_app.py) |
| Node | [Native WebSocket client](https://github.com/openai/openai-node/blob/v7.80.0/examples/realtime/websocket.ts), [server transport](https://github.com/openai/openai-node/blob/v7.80.0/examples/realtime/ws.ts), [loopback tests](https://github.com/openai/openai-node/blob/v7.80.0/tests/realtime-node-loopback.test.ts) |
| .NET | [Audio updates](https://github.com/openai/openai-dotnet/blob/OpenAI_2.14.0/examples/Realtime/Example01_AudioFromFileWithToolsAsync.cs), [Realtime tests](https://github.com/openai/openai-dotnet/blob/OpenAI_2.14.0/tests/Realtime/RealtimeTests.cs) |
| Java | [Realtime connection](https://github.com/openai/openai-java/blob/v4.119.0/openai-java-example/src/main/java/com/openai/example/RealtimeWebSocketExample.java), [connection tests](https://github.com/openai/openai-java/blob/v4.119.0/openai-java-client-okhttp/src/test/kotlin/com/openai/client/okhttp/RealtimeConnectionTest.kt) |
| Go | [Realtime client](https://github.com/openai/openai-go/blob/v4.13.0/realtime/README.md), [WebSocket tests](https://github.com/openai/openai-go/blob/v4.13.0/realtime/realtime_websocket_test.go) |
| Ruby | [Voice turn](https://github.com/openai/openai-ruby/blob/v0.102.0/examples/realtime/websocket_voice_turn.rb), [example tests](https://github.com/openai/openai-ruby/blob/v0.102.0/test/openai/realtime/websocket_voice_turn_example_test.rb) |

From the repo root, `npm test` checks every example against its source and every preset against the server request. It also runs the TypeScript example and the server against a local WebSocket fixture and checks the cURL request against a local HTTP server. The [browser test](../tests/browser/demo.spec.ts) checks every dropdown choice and the copied contents. These checks need no API credentials. When changing a language’s SDK or example, also run its live command above.
