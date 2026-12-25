# Spec Delta

## Purpose

Lets Voithos deliver assistant responses through local speech synthesis as well as the console, making spoken question-and-answer interaction possible without requiring a cloud speech service.

## ADDED Requirements

### Requirement: Speak assistant responses
Voithos SHALL speak each non-empty assistant answer using the selected local Kokoro voice and SHALL also display the answer in the console.

#### Scenario: Answer is spoken with the selected voice
- **WHEN** a non-empty assistant answer is received and the selected Kokoro voice is available
- **THEN** Voithos speaks the answer and displays the same answer in the console

#### Scenario: Speech output is unavailable
- **WHEN** speech output fails or is unavailable
- **THEN** Voithos displays the answer and a clear speech-output error without terminating the application

#### Scenario: Selected voice is unavailable
- **WHEN** the configured Kokoro voice is not available
- **THEN** Voithos reports the invalid voice configuration without silently selecting a different voice

### Requirement: Do not speak empty responses
Voithos SHALL NOT invoke speech output for an empty assistant response.

#### Scenario: Empty answer
- **WHEN** the assistant returns an empty response
- **THEN** Voithos does not start speech synthesis and displays a clear empty-response message
