import fs from 'bare-fs'
import NDKObject from 'bare-ndk/object'
import './own-theme.ts'
import prompt from './prompt.ts'

// Any answer from another thread wakes ekho, and this one takes a moment.
prompt(NDKObject as any, (done) => fs.access('/', done))
