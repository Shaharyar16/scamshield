
# Judge build (R8 on). Keep our own code whole: core parses model JSON with kotlinx.serialization, the app's
# @Generable / @Serializable schema classes are read by Firebase AI Logic, and Room / History rows use @Serializable
# helpers. The size win from shrinking them is tiny; the risk of a stripped serializer is not.
-keep class com.scamshield.core.** { *; }
-keep class com.scamshield.app.** { *; }
-keepattributes *Annotation*, InnerClasses, Signature, EnclosingMethod, RuntimeVisibleAnnotations, AnnotationDefault
# Firebase AI Logic (experimental on-device + hybrid SDK): keep its types and serializers as they are.
-keep class com.google.firebase.ai.** { *; }
-dontwarn com.google.firebase.ai.**
