# Spec Delta

## Purpose

Captures push-to-talk speech on Windows and converts each utterance locally into plain text with bounded latency, reliable cleanup, and clear failure messages, providing a microphone-independent text input for later routing.

## ADDED Requirements

### Requirement: Push-to-talk state handling
The application SHALL start recording when Enter is pressed while idle, stop recording and begin transcription when Enter is pressed while recording, and ignore Enter while transcription is in progress.

#### Scenario: Start recording from idle
- **WHEN** the application is idle and the user presses Enter
- **THEN** recording starts and the application displays a recording prompt

#### Scenario: Stop recording and transcribe
- **WHEN** the application is recording and the user presses Enter
- **THEN** recording stops and transcription begins for that utterance

#### Scenario: Input ignored while transcribing
- **WHEN** transcription is in progress and the user presses Enter
- **THEN** no new recording starts and no second transcription is launched

### Requirement: Recordings produce finalized standard WAV audio
Each stopped recording SHALL produce a complete, readable 16 kHz mono 16-bit PCM WAV file for transcription, and stopping SHALL finish within a bounded wait even if the recorder does not exit promptly.

#### Scenario: Standard recording format
- **WHEN** the user records an utterance and stops it
- **THEN** the resulting WAV file is valid and readable as 16 kHz, mono, 16-bit PCM audio

#### Scenario: Unresponsive recorder during stop
- **WHEN** the recorder does not exit within the bounded stop wait after recording is stopped
- **THEN** the application terminates it and reports or handles the recording failure without hanging

### Requirement: Transcription runs on demand for each utterance
The application SHALL run local speech-to-text only after a recording stops, SHALL print the transcribed text on success, and SHALL not keep a transcription process running between utterances.

#### Scenario: Successful transcription printed
- **WHEN** a recording containing speech stops and transcription succeeds
- **THEN** the transcript is printed and the application returns to the idle prompt

#### Scenario: No resident transcription process
- **WHEN** the application is idle between utterances
- **THEN** no speech-to-text process is running

### Requirement: Stop-to-transcript delay is reported
The application SHALL display the elapsed time from stopping a recording until its transcript is ready.

#### Scenario: Timing shown with transcript
- **WHEN** a recording is successfully transcribed
- **THEN** the console shows the elapsed stop-to-transcript time alongside the result

### Requirement: Temporary audio is always deleted
The application SHALL delete the temporary audio file after successful transcription, empty or too-short audio, transcription failure, and user interruption.

#### Scenario: Deleted after success
- **WHEN** transcription completes successfully and the transcript is printed
- **THEN** the temporary WAV file no longer exists

#### Scenario: Deleted after failure
- **WHEN** recording or transcription fails after a temporary file was created
- **THEN** the temporary WAV file no longer exists

#### Scenario: Interrupt cleans up and exits
- **WHEN** the user presses Ctrl+C while idle, recording, or transcribing
- **THEN** any active child process is stopped and any temporary WAV file is deleted before the application exits

### Requirement: Too-short and non-speech audio produce no transcript
The application SHALL skip transcription for recordings shorter than 0.3 seconds and SHALL treat empty transcription output or output containing only non-speech tokens as no speech, displaying a clear message and returning to idle.

#### Scenario: Recording too short
- **WHEN** the user stops a recording before it contains 0.3 seconds of audio
- **THEN** transcription is not started, a clear "nothing recorded" message is shown, the temporary file is deleted, and the application returns to idle

#### Scenario: No speech detected
- **WHEN** a recording is transcribed and the cleaned transcript is empty or only non-speech markers such as `[BLANK_AUDIO]`
- **THEN** the application reports that no speech was detected, deletes the temporary file, and returns to idle without treating it as a failure

### Requirement: Recording failures are reported without exiting
The application SHALL report recorder startup failures, missing microphones, and non-zero recorder exits with a clear message that indicates the recording setup failed, then return to the idle prompt without terminating.

#### Scenario: Recorder executable missing
- **WHEN** the configured recorder cannot be started because its executable is missing
- **THEN** the application shows a clear error naming the recorder configuration and returns to idle

#### Scenario: Microphone unavailable or recorder fails
- **WHEN** recording fails because the configured microphone cannot be opened or the recorder exits with an error
- **THEN** the application shows a clear error with useful diagnostic detail and returns to idle

### Requirement: Transcription failures are reported without exiting
The application SHALL report a missing transcription executable or model, a non-zero transcription exit, and a transcription timeout with clear messages, terminate hung transcription processes, and return to the idle prompt without terminating.

#### Scenario: Transcription executable or model missing
- **WHEN** transcription cannot start because the configured executable or model path is invalid
- **THEN** the application shows a clear error naming the transcription configuration and returns to idle

#### Scenario: Transcription exits with an error
- **WHEN** the transcription process exits with a non-zero status
- **THEN** the application shows a clear error including relevant diagnostic output and returns to idle

#### Scenario: Transcription times out
- **WHEN** transcription exceeds its time limit
- **THEN** the transcription process is terminated, a timeout message is shown, and the application returns to idle

### Requirement: Configuration is validated at startup
The application SHALL load configuration for the recorder executable, transcription executable, model path, and microphone device before starting the interactive loop and SHALL exit with a readable error if the configuration is missing or invalid.

#### Scenario: Valid configuration loads
- **WHEN** the application starts with a complete, valid configuration
- **THEN** it enters the idle prompt ready to record

#### Scenario: Missing or invalid configuration
- **WHEN** the configuration file is missing, malformed, or fails validation
- **THEN** the application prints a clear error identifying the problem and exits without entering the recording loop
