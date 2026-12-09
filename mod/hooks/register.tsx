import type { Register } from 'claude-code'

// v0 stub: draws the Make It Known chip on the hint line, then the app's own hint.
// Playback, auto-read and the dictionary land in the build order in README.md.
export const register: Register = on => {
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="row">
        <Text color="cyan">〰 known  </Text>
        {await next(e)}
      </Box>
    )
  })
}
