const actionCopy = {
  'create chat': 'Couldn’t start a new chat.',
  'open chat': 'Couldn’t open that chat.',
  'rename chat': 'Couldn’t rename the chat.',
  'delete chat': 'Couldn’t delete the chat.',
  'clear chat': 'Couldn’t clear the conversation.',
  'stop run': 'Couldn’t stop the run.',
  'resume run': 'Couldn’t resume the run.',
  'retry task': 'Couldn’t retry the task.',
  'delete run': 'Couldn’t delete the run.',
  'finish run': 'The simulation stopped before it finished.',
  'update team': 'Couldn’t change Maya’s setting.',
  'refresh chat': 'Couldn’t refresh the conversation.',
  'send message': 'Couldn’t confirm that the message was delivered.',
  'refresh runs': 'Couldn’t refresh the saved runs.',
  'search library': 'Couldn’t search the knowledge base.',
  'open artifact': 'Couldn’t open the saved file.',
  'download artifact': 'Couldn’t download the saved file.',
  'load results': 'Couldn’t load the run results.',
  'copy message': 'Couldn’t copy the message.',
  'save provider': 'Couldn’t save the provider settings.',
  'test connection': 'The connection test didn’t pass.',
  'test search': 'The web-search test didn’t pass.',
} as const

export type StudioAction = keyof typeof actionCopy
export type ReportActionError = (action: StudioAction, error?: unknown) => void

export function actionFeedback(action: StudioAction, error: unknown) {
  const detail = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  // Use diagnostics to pick recovery copy; never return provider payloads or paths.
  const hint = /same|different|original/i.test(detail) && /provider|checkpoint/i.test(detail) && (action === 'resume run' || action === 'retry task')
    ? 'Select the provider and model settings you used to start the run, then try again.'
    : /stop.*before delet|still running|run is (?:already )?running|still stopping/i.test(detail)
      ? 'Wait for the simulation to stop or finish, then try again.'
      : /not found|no longer exists|not available/i.test(detail) && !action.includes('test')
        ? 'Refresh the studio and select the item again.'
        : /failed to fetch|network|load failed|HTTP (?:502|503|504)/i.test(detail)
          ? 'Check that the local studio is running, then try again.'
          : action === 'copy message' ? 'Select the text and copy it manually.'
            : action === 'test connection' ? 'Check the API key, endpoint, and primary model in Provider settings.'
              : action === 'test search' ? 'Check the selected search method and any key it requires.'
                : action === 'save provider' ? 'Check the model IDs, endpoint, and search settings, then try again.'
                  : action === 'finish run' ? 'Open Waves and select Resume Checkpoint to try again.'
                    : action === 'send message' ? 'Check the conversation before sending it again.'
                    : 'Try again. If it still fails, reload the studio.'
  return `${actionCopy[action]} ${hint}`
}