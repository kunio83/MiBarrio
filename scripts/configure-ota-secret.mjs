import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
execFileSync('gh',['secret','set','OTA_SIGNING_KEY','--repo','kunio83/MiBarrio'],{input:readFileSync('data/ota/private.pem'),stdio:['pipe','inherit','inherit']});
