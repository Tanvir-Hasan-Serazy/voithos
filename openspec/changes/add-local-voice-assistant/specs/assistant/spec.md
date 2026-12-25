# Spec Delta

## Purpose

Provides conversational responses and a constrained action surface for Voithos, so users can ask spoken questions and request supported actions without treating arbitrary speech as executable commands.

## ADDED Requirements

### Requirement: Handle recognized utterances
The assistant SHALL receive each non-empty recognized utterance, preserve its visibility in the console, and return control to the ready prompt after handling it.

#### Scenario: Recognized utterance is handled
- **WHEN** speech-to-text produces a non-empty transcript
- **THEN** Voithos displays the transcript and passes it to assistant handling before returning to the ready prompt

#### Scenario: Assistant handling fails
- **WHEN** a transcript is available but assistant handling fails
- **THEN** Voithos preserves the printed transcript, reports the error, and returns to the ready prompt

### Requirement: Answer spoken questions
The assistant SHALL submit a recognized utterance that is not a supported action to the configured language-model provider and display the returned answer.

#### Scenario: Question receives an answer
- **WHEN** the user asks a question and the configured provider returns an answer
- **THEN** Voithos displays the answer and makes it available to speech output

#### Scenario: Provider is unavailable
- **WHEN** the provider cannot be reached or returns an error
- **THEN** Voithos displays a clear assistant error, returns to the ready state, and remains usable for a later utterance

### Requirement: Keep the model provider replaceable
The assistant SHALL select its configured provider through a provider-neutral boundary, and this change SHALL provide a local provider without requiring a cloud account or API key.

#### Scenario: Local provider is selected
- **WHEN** configuration selects the local provider and its runtime is available
- **THEN** Voithos sends the utterance to the local provider and displays the response

#### Scenario: Local provider is not available
- **WHEN** configuration selects the local provider but its runtime or model is unavailable
- **THEN** Voithos reports which local-provider configuration is unavailable and does not silently send the utterance to a cloud service

### Requirement: Launch only explicitly permitted applications
The assistant SHALL launch an application only when the request matches an application explicitly configured as permitted, and SHALL NOT pass recognized speech to a shell for execution.

#### Scenario: Permitted application is requested
- **WHEN** the user requests an application that matches a configured permitted application
- **THEN** Voithos launches that configured application and reports the action result

#### Scenario: Application is not permitted
- **WHEN** the user requests an application that is not in the configured permitted applications
- **THEN** Voithos declines to launch it, explains that it is not permitted, and remains ready for another utterance

#### Scenario: Launch fails
- **WHEN** a configured permitted application cannot be started
- **THEN** Voithos displays a clear launch error and remains usable

### Requirement: Do not perform unsupported actions
The assistant SHALL not claim an action was completed unless the corresponding action adapter reports success.

#### Scenario: Unsupported request
- **WHEN** the user asks for an action that has no supported action adapter
- **THEN** Voithos explains that it cannot perform that action and does not execute a command or program

