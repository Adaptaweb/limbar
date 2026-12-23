//! A Windows job object around a child process, so ending it also ends the processes it started.

use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};

use windows::Win32::Foundation::HANDLE;
use windows::Win32::System::JobObjects::{AssignProcessToJobObject, CreateJobObjectW, TerminateJobObject};

/// Plain job, no limits: closing it ends nothing, so a finished run leaves no side effects. Only `kill` ends what it holds.
pub struct Job(OwnedHandle);

impl Job {
    /// None when Windows refuses (Crest itself sits in a job that forbids nesting); the process alone is ended then.
    pub fn hold(child: &std::process::Child) -> Option<Job> {
        unsafe {
            let job = OwnedHandle::from_raw_handle(CreateJobObjectW(None, None).ok()?.0);
            AssignProcessToJobObject(HANDLE(job.as_raw_handle()), HANDLE(child.as_raw_handle())).ok()?;
            Some(Job(job))
        }
    }

    pub fn kill(&self) {
        let _ = unsafe { TerminateJobObject(HANDLE(self.0.as_raw_handle()), 1) };
    }
}
