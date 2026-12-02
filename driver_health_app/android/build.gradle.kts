allprojects {
    repositories {
        google()
        mavenCentral()
    }
}

val newBuildDir: Directory =
    rootProject.layout.buildDirectory
        .dir("../../build")
        .get()
rootProject.layout.buildDirectory.value(newBuildDir)

subprojects {
    val newSubprojectBuildDir: Directory = newBuildDir.dir(project.name)
    project.layout.buildDirectory.value(newSubprojectBuildDir)
}
// flutter_blue_plus 1.34 still declares compileSdk 33, the other plugins need 34+.
// Newer flutter_blue_plus versions conflict with connectivity_plus (Linux dbus).
subprojects {
    if (name == "flutter_blue_plus") {
        afterEvaluate {
            extensions.findByName("android")?.let { android ->
                android.javaClass
                    .getMethod("setCompileSdk", Integer::class.java)
                    .invoke(android, 36)
            }
        }
    }
}
subprojects {
    project.evaluationDependsOn(":app")
}

tasks.register<Delete>("clean") {
    delete(rootProject.layout.buildDirectory)
}
