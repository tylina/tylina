use std::{
    collections::HashMap,
    num::NonZeroUsize,
    path::Path,
    sync::{Arc, Mutex, MutexGuard},
};

use tinymist_world::package::registry::{
    HttpRegistry, PackageError, PackageIndexEntry, PackageRegistry, PackageSpec,
};

pub struct TylinaPackageRegistry {
    synchronized: SynchronizedPackageRegistry<HttpRegistry>,
}

impl Default for TylinaPackageRegistry {
    fn default() -> Self {
        Self {
            synchronized: SynchronizedPackageRegistry::new(HttpRegistry::default()),
        }
    }
}

impl PackageRegistry for TylinaPackageRegistry {
    fn reset(&mut self) {
        self.synchronized.reset();
    }

    fn revision(&self) -> Option<NonZeroUsize> {
        self.synchronized.revision()
    }

    fn resolve(&self, spec: &PackageSpec) -> Result<Arc<Path>, PackageError> {
        self.synchronized.resolve(spec)
    }

    fn packages(&self) -> &[PackageIndexEntry] {
        self.synchronized.packages()
    }
}

struct SynchronizedPackageRegistry<R> {
    inner: R,
    package_locks: Mutex<HashMap<PackageSpec, Arc<Mutex<()>>>>,
}

impl<R> SynchronizedPackageRegistry<R> {
    fn new(inner: R) -> Self {
        Self {
            inner,
            package_locks: Mutex::new(HashMap::new()),
        }
    }

    fn package_lock(&self, spec: &PackageSpec) -> Arc<Mutex<()>> {
        lock_unpoisoned(&self.package_locks)
            .entry(spec.clone())
            .or_default()
            .clone()
    }
}

impl<R: Default> Default for SynchronizedPackageRegistry<R> {
    fn default() -> Self {
        Self::new(R::default())
    }
}

impl<R: PackageRegistry> PackageRegistry for SynchronizedPackageRegistry<R> {
    fn reset(&mut self) {
        self.inner.reset();
        self.package_locks
            .get_mut()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clear();
    }

    fn revision(&self) -> Option<NonZeroUsize> {
        self.inner.revision()
    }

    fn resolve(&self, spec: &PackageSpec) -> Result<Arc<Path>, PackageError> {
        let package_lock = self.package_lock(spec);
        let _guard = lock_unpoisoned(&package_lock);
        self.inner.resolve(spec)
    }

    fn packages(&self) -> &[PackageIndexEntry] {
        self.inner.packages()
    }
}

fn lock_unpoisoned<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[cfg(test)]
mod tests {
    use std::{
        str::FromStr,
        sync::{
            Barrier,
            atomic::{AtomicUsize, Ordering},
        },
        thread,
        time::Duration,
    };

    use super::*;

    #[derive(Default)]
    struct ConcurrentResolveProbe {
        active: AtomicUsize,
        max_active: AtomicUsize,
    }

    impl PackageRegistry for ConcurrentResolveProbe {
        fn resolve(&self, spec: &PackageSpec) -> Result<Arc<Path>, PackageError> {
            let active = self.active.fetch_add(1, Ordering::SeqCst) + 1;
            self.max_active.fetch_max(active, Ordering::SeqCst);
            thread::sleep(Duration::from_millis(20));
            self.active.fetch_sub(1, Ordering::SeqCst);
            Err(PackageError::NotFound(spec.clone()))
        }
    }

    #[test]
    fn serializes_concurrent_resolution_of_the_same_package() {
        let registry = Arc::new(SynchronizedPackageRegistry::new(
            ConcurrentResolveProbe::default(),
        ));
        let spec = PackageSpec::from_str("@preview/example:1.0.0")
            .expect("fixture package spec should parse");
        let start = Arc::new(Barrier::new(5));

        let threads = (0..4)
            .map(|_| {
                let registry = Arc::clone(&registry);
                let spec = spec.clone();
                let start = Arc::clone(&start);
                thread::spawn(move || {
                    start.wait();
                    let _ = registry.resolve(&spec);
                })
            })
            .collect::<Vec<_>>();

        start.wait();
        for thread in threads {
            thread.join().expect("resolve worker should finish");
        }

        assert_eq!(registry.inner.max_active.load(Ordering::SeqCst), 1);
    }
}
